"""
UDP receiver for ESP32-WROOM one-way telemetry broadcasts.

Protocol
--------
  Source    : ESP32-WROOM, any IP on the local LAN
  Dest      : UDP broadcast 255.255.255.255 → port 4211
  Payload   : UTF-8 JSON, one object per datagram, ~500 ms interval
  ACKs      : none — fire and forget; we never transmit anything back

Expected JSON fields (firmware contract):
  device        str
  wifiConnected bool
  rssiDbm       number
  motorsRunning bool
  mode          str   "AUTO" | "STOP"
  distanceCm    number
  pirMotion     bool
  gasRaw        number
  gasVoltage    number
  sensorReadings int

Design
------
  Runs on a dedicated daemon thread decoupled from the FastAPI event loop.
  After storing each valid packet in WroomState, it calls an asyncio
  callback (on_valid_packet) so the WebSocket manager and database can
  process the real packet without threading issues.
"""
from __future__ import annotations

import asyncio
import json
import logging
import socket
import threading
from typing import Callable, Optional

from .wroom_state import WroomState

logger = logging.getLogger("resq_rover.wroom")

UDP_HOST          = "0.0.0.0"
MAX_DATAGRAM_SIZE = 2048          # JSON packets are well under 1 KB
RECV_BUFFER_SIZE  = 512 * 1024   # 512 KB kernel receive buffer
SOCKET_TIMEOUT    = 1.0          # seconds; lets loop check self._running


def _validate_and_sanitize(packet: dict) -> Optional[dict]:
    """Validate structure and sanitize types where possible."""
    # Ensure device is set
    device = packet.get("device")
    if not device or not isinstance(device, str):
        device = "rover-01"
    packet["device"] = device.strip()

    # Validate distanceCm
    dist = packet.get("distanceCm")
    if dist is None or not isinstance(dist, (int, float)):
        return None

    # Validate gasRaw
    gas = packet.get("gasRaw")
    if gas is None or not isinstance(gas, (int, float)):
        return None

    # Validate pirMotion (accept bool or int 0/1)
    pir = packet.get("pirMotion")
    if pir is None or not isinstance(pir, (bool, int)):
        return None
    packet["pirMotion"] = bool(pir)

    # Validate motorsRunning (accept bool or int 0/1)
    motors = packet.get("motorsRunning")
    if motors is None or not isinstance(motors, (bool, int)):
        return None
    packet["motorsRunning"] = bool(motors)

    # Validate mode
    mode = packet.get("mode")
    if not mode or not isinstance(mode, str):
        mode = "STOP"
    packet["mode"] = mode.strip().upper()

    return packet


class WroomUDPReceiver:
    """
    Lifecycle
    ---------
    Call start() once at application startup.
    Call stop() at application shutdown.
    start() is idempotent.
    """

    def __init__(
        self,
        state: WroomState,
        port: int,
        loop: Optional[asyncio.AbstractEventLoop] = None,
        on_valid_packet: Optional[Callable[[dict, str], None]] = None,
    ) -> None:
        self._state           = state
        self._port            = port
        self._loop            = loop
        self._on_valid_packet = on_valid_packet
        self._socket: Optional[socket.socket] = None
        self._thread: Optional[threading.Thread] = None
        self._running         = False
        self.socket_errors    = 0

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def start(self, loop: Optional[asyncio.AbstractEventLoop] = None) -> None:
        if self._running:
            return
        if loop is not None:
            self._loop = loop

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
        self._thread  = threading.Thread(
            target=self._receive_loop,
            name="WroomUDPReceiver",
            daemon=True,
        )
        self._thread.start()
        logger.info("[WROOM UDP] Listening on %s:%d", UDP_HOST, self._port)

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
        logger.info("[WROOM UDP] Stopped.")

    def get_stats(self) -> dict:
        return {
            "port":             self._port,
            "running":          self._running,
            "socket_errors":    self.socket_errors,
            **self._state.get_status(),
        }

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _receive_loop(self) -> None:
        while self._running:
            try:
                raw, addr = self._socket.recvfrom(MAX_DATAGRAM_SIZE)
            except socket.timeout:
                continue
            except OSError:
                if self._running:
                    self.socket_errors += 1
                    logger.warning("[WROOM UDP] Socket error — receiver stopping.")
                break
            except Exception as exc:
                self.socket_errors += 1
                logger.error("[WROOM UDP] Unexpected error: %s", exc)
                continue

            sender_ip = addr[0]

            # --- Parse ---
            try:
                packet = json.loads(raw.decode("utf-8"))
            except (json.JSONDecodeError, UnicodeDecodeError):
                self._state.increment_invalid()
                logger.debug("[WROOM UDP] Malformed JSON from %s", sender_ip)
                continue

            if not isinstance(packet, dict):
                self._state.increment_invalid()
                continue

            # --- Validate and sanitize ---
            clean_packet = _validate_and_sanitize(packet)
            if clean_packet is None:
                self._state.increment_invalid()
                logger.debug("[WROOM UDP] Invalid packet fields from %s: %s", sender_ip, list(packet.keys()))
                continue

            # --- Store in state ---
            self._state.update(clean_packet, sender_ip)

            # --- Schedule callback on the event loop ---
            if self._on_valid_packet is not None and self._loop is not None and self._loop.is_running():
                try:
                    coro = self._on_valid_packet(clean_packet, sender_ip)
                    asyncio.run_coroutine_threadsafe(coro, self._loop)
                except Exception as exc:
                    logger.error("[WROOM UDP] Broadcast scheduling error: %s", exc)
