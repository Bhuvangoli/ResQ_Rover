"""
UDP receiver for ESP32-CAM MJPEG broadcast stream.

Binds to 0.0.0.0:<port> and reads datagrams on a dedicated daemon thread.
Parsed packets are handed to FrameReassembler; completed frames are published
to LatestFrameStore.

The receiver is intentionally decoupled from FastAPI's asyncio event loop so
that packet processing never blocks HTTP request handling.
"""
from __future__ import annotations

import collections
import logging
import socket
import threading
import time
from typing import Optional

from .frame_reassembler import FrameReassembler
from .frame_store import LatestFrameStore

logger = logging.getLogger("resq_rover.camera")

UDP_HOST          = "0.0.0.0"
MAX_DATAGRAM_SIZE = 1200          # firmware sends at most ~1200 bytes per packet
RECV_BUFFER_SIZE  = 2 * 1024 * 1024   # 2 MB kernel receive buffer
SOCKET_TIMEOUT    = 1.0          # seconds; lets the loop check self._running
RATE_WINDOW_S     = 3.0


class CameraUDPReceiver:
    """
    Lifecycle: call start() once; call stop() on application shutdown.
    start() is idempotent — calling it again while running is a no-op.
    """

    def __init__(self, frame_store: LatestFrameStore, port: int) -> None:
        self._frame_store   = frame_store
        self._port          = port
        self._reassembler   = FrameReassembler()
        self._socket: Optional[socket.socket] = None
        self._thread: Optional[threading.Thread] = None
        self._running       = False

        # Counters & rate
        self.packets_received = 0
        self.socket_errors    = 0
        self._packet_times    = collections.deque()
        self._lock            = threading.Lock()

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def start(self) -> None:
        if self._running:
            return

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, RECV_BUFFER_SIZE)
        except OSError:
            pass  # non-fatal; OS may cap the value

        sock.bind((UDP_HOST, self._port))
        sock.settimeout(SOCKET_TIMEOUT)
        self._socket  = sock
        self._running = True

        self._thread = threading.Thread(
            target=self._receive_loop,
            name="CameraUDPReceiver",
            daemon=True,
        )
        self._thread.start()

        logger.info("[CAMERA UDP] Listening on %s:%d", UDP_HOST, self._port)

    def stop(self) -> None:
        self._running = False
        if self._socket:
            try:
                self._socket.close()
            except OSError:
                pass
            self._socket = None
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=3.0)
        logger.info("[CAMERA UDP] Stopped.")

    def get_packet_rate(self) -> float:
        now = time.time()
        with self._lock:
            cutoff = now - RATE_WINDOW_S
            while self._packet_times and self._packet_times[0] < cutoff:
                self._packet_times.popleft()
            if not self._packet_times:
                return 0.0
            return round(len(self._packet_times) / RATE_WINDOW_S, 2)

    def get_stats(self) -> dict:
        now = time.time()
        with self._lock:
            cutoff = now - RATE_WINDOW_S
            while self._packet_times and self._packet_times[0] < cutoff:
                self._packet_times.popleft()
            pkt_rate = round(len(self._packet_times) / RATE_WINDOW_S, 2) if self._packet_times else 0.0

        return {
            "port":             self._port,
            "running":          self._running,
            "packets_received": self.packets_received,
            "packet_rate":      pkt_rate,
            "socket_errors":    self.socket_errors,
            **self._reassembler.get_stats(),
        }

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _receive_loop(self) -> None:
        while self._running:
            try:
                datagram, _addr = self._socket.recvfrom(MAX_DATAGRAM_SIZE)
            except socket.timeout:
                continue
            except OSError:
                if self._running:
                    self.socket_errors += 1
                    logger.warning("[CAMERA UDP] Socket error — receiver stopping.")
                break
            except Exception as exc:
                self.socket_errors += 1
                logger.error("[CAMERA UDP] Unexpected error: %s", exc)
                continue

            now = time.time()
            with self._lock:
                self.packets_received += 1
                self._packet_times.append(now)

            result = self._reassembler.process_packet(datagram)
            if result is not None:
                frame_id, jpeg = result
                self._frame_store.publish(frame_id, jpeg)
