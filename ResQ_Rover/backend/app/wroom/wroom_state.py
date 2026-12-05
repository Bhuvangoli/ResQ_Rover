"""
In-memory store for the latest WROOM telemetry packet.

Thread-safe: written by the UDP receiver thread, read by FastAPI coroutines.

Freshness thresholds
--------------------
  CONNECTING — no packet received yet
  RECEIVING  — last packet arrived within 3.0 s (WROOM broadcasts every ~500 ms)
  STALE      — last packet arrived 3.0–10.0 s ago
  OFFLINE    — last packet > 10.0 s ago
"""
from __future__ import annotations

import collections
import threading
import time
from typing import Optional

LIVE_THRESHOLD  = 3.0   # seconds; ~6 missed packets at 500 ms interval
STALE_THRESHOLD = 10.0  # seconds; after 10s considered offline
RATE_WINDOW_S   = 3.0   # window duration for measuring packets per second


class WroomState:
    """Single-writer, many-reader telemetry state store."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._latest: Optional[dict] = None
        self._received_at: Optional[float] = None   # time.time() of last valid packet
        self._sender_addr: Optional[str]  = None
        self.packets_received    = 0
        self.invalid_packets     = 0
        self._packet_times       = collections.deque()
        self.mode: str           = "STOP"
        self.motors_running: bool = False

    # ------------------------------------------------------------------
    # Writer — called from UDP receiver thread
    # ------------------------------------------------------------------

    def update(self, packet: dict, sender_addr: str) -> None:
        now = time.time()
        with self._lock:
            self._latest      = packet
            self._received_at = now
            self._sender_addr = sender_addr
            self.packets_received += 1
            self._packet_times.append(now)
            # Prune timestamps older than RATE_WINDOW_S
            cutoff = now - RATE_WINDOW_S
            while self._packet_times and self._packet_times[0] < cutoff:
                self._packet_times.popleft()

            # Sync mode & motors_running if present in packet
            if "mode" in packet and packet["mode"]:
                self.mode = str(packet["mode"])
            if "motorsRunning" in packet and packet["motorsRunning"] is not None:
                self.motors_running = bool(packet["motorsRunning"])

    def increment_invalid(self) -> None:
        with self._lock:
            self.invalid_packets += 1

    def set_mode(self, mode: str, motors_running: bool) -> None:
        """Update mode/motors from a motor command endpoint."""
        with self._lock:
            self.mode = mode
            self.motors_running = motors_running
            if self._latest is not None:
                self._latest["mode"] = mode
                self._latest["motorsRunning"] = motors_running

    # ------------------------------------------------------------------
    # Readers — called from FastAPI / WebSocket coroutines
    # ------------------------------------------------------------------

    def get_latest(self) -> Optional[dict]:
        """Return a shallow copy of the latest packet, or None."""
        with self._lock:
            return dict(self._latest) if self._latest else None

    def get_freshness(self) -> str:
        """Return 'receiving', 'stale', 'offline', or 'connecting'."""
        with self._lock:
            return self._freshness()

    def get_packet_rate(self) -> float:
        """Measured packets per second over the last RATE_WINDOW_S seconds."""
        now = time.time()
        with self._lock:
            cutoff = now - RATE_WINDOW_S
            while self._packet_times and self._packet_times[0] < cutoff:
                self._packet_times.popleft()
            if not self._packet_times:
                return 0.0
            # If the device is offline, rate is 0
            if self._received_at is None or (now - self._received_at > LIVE_THRESHOLD):
                return 0.0
            return round(len(self._packet_times) / RATE_WINDOW_S, 2)

    def get_status(self) -> dict:
        """Diagnostic snapshot for GET /api/telemetry/status and diagnostics."""
        now = time.time()
        with self._lock:
            age = None
            if self._received_at is not None:
                age = round(now - self._received_at, 3)

            cutoff = now - RATE_WINDOW_S
            while self._packet_times and self._packet_times[0] < cutoff:
                self._packet_times.popleft()

            rate = 0.0
            if self._packet_times and (age is not None and age <= LIVE_THRESHOLD):
                rate = round(len(self._packet_times) / RATE_WINDOW_S, 2)

            freshness = self._freshness()
            status_label = {
                "live": "Receiving",
                "receiving": "Receiving",
                "stale": "Stale",
                "offline": "Offline",
                "connecting": "Connecting",
            }.get(freshness, "Offline")

            return {
                "has_data":                self._latest is not None,
                "freshness":               freshness,
                "status":                  status_label,
                "last_received_at":        self._received_at,
                "last_packet_age_seconds": age,
                "packet_rate":             rate,
                "packets_received":        self.packets_received,
                "invalid_packets":         self.invalid_packets,
                "last_sender":             self._sender_addr,
                "mode":                    self.mode,
                "motors_running":          self.motors_running,
            }

    # ------------------------------------------------------------------
    # Private helpers — must be called while lock is held
    # ------------------------------------------------------------------

    def _freshness(self) -> str:
        if self._received_at is None:
            return "connecting"
        age = time.time() - self._received_at
        if age <= LIVE_THRESHOLD:
            return "receiving"
        if age <= STALE_THRESHOLD:
            return "stale"
        return "offline"
