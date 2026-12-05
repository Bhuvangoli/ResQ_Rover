"""
Latest-frame store.

Holds exactly one complete JPEG at a time.
publish() replaces whatever was there; get_latest() returns a snapshot dict.
Thread-safe; designed for one writer (UDP receiver thread) and many readers
(MJPEG generator coroutines).

Frame-ID wraparound note
------------------------
frame_id is a uint32 from the ESP32. At ~30 fps it wraps after ~16 weeks of
continuous operation, which is acceptable for this prototype. publish() always
replaces the stored frame unconditionally; a delayed out-of-order frame from an
earlier reassembly window could theoretically overwrite a newer one, but only
if the two frame IDs are within the same FRAME_TIMEOUT window — which the
reassembler already bounds to 1.5 s.
"""
from __future__ import annotations

import collections
import threading
import time
from typing import Optional

LIVE_THRESHOLD  = 3.0   # seconds before frame is considered stale
OFFLINE_THRESHOLD = 8.0 # seconds before camera is considered offline
RATE_WINDOW_S   = 3.0   # window for measuring fps


class LatestFrameStore:
    def __init__(self) -> None:
        self._lock      = threading.Lock()
        self._jpeg:      Optional[bytes] = None
        self._frame_id:  Optional[int]   = None
        self._timestamp: Optional[float] = None
        self.total_frames = 0
        self._frame_times = collections.deque()

    def publish(self, frame_id: int, jpeg: bytes) -> None:
        now = time.time()
        with self._lock:
            self._jpeg      = jpeg
            self._frame_id  = frame_id
            self._timestamp = now
            self.total_frames += 1
            self._frame_times.append(now)

            cutoff = now - RATE_WINDOW_S
            while self._frame_times and self._frame_times[0] < cutoff:
                self._frame_times.popleft()

    def get_latest(self) -> Optional[dict]:
        with self._lock:
            if self._jpeg is None:
                return None
            return {
                "frame_id":  self._frame_id,
                "jpeg":      self._jpeg,
                "timestamp": self._timestamp,
            }

    def get_freshness(self) -> str:
        """Return 'receiving', 'stale', 'offline', or 'connecting'."""
        with self._lock:
            return self._freshness()

    def get_frame_rate(self) -> float:
        """Calculate complete frames per second over the last RATE_WINDOW_S seconds."""
        now = time.time()
        with self._lock:
            cutoff = now - RATE_WINDOW_S
            while self._frame_times and self._frame_times[0] < cutoff:
                self._frame_times.popleft()
            if not self._frame_times:
                return 0.0
            if self._timestamp is None or (now - self._timestamp > LIVE_THRESHOLD):
                return 0.0
            return round(len(self._frame_times) / RATE_WINDOW_S, 2)

    def get_stats(self) -> dict:
        now = time.time()
        with self._lock:
            age = None
            if self._timestamp is not None:
                age = round(now - self._timestamp, 3)

            cutoff = now - RATE_WINDOW_S
            while self._frame_times and self._frame_times[0] < cutoff:
                self._frame_times.popleft()

            fps = 0.0
            if self._frame_times and (age is not None and age <= LIVE_THRESHOLD):
                fps = round(len(self._frame_times) / RATE_WINDOW_S, 2)

            freshness = self._freshness()
            status_label = {
                "live": "Receiving",
                "receiving": "Receiving",
                "stale": "Stale",
                "offline": "Offline",
                "connecting": "Connecting",
            }.get(freshness, "Offline")

            return {
                "has_frame":              self._jpeg is not None,
                "frame_id":               self._frame_id,
                "total_frames":           self.total_frames,
                "last_frame_timestamp":   self._timestamp,
                "last_frame_age_seconds": age,
                "frame_rate":             fps,
                "freshness":              freshness,
                "status":                 status_label,
            }

    def _freshness(self) -> str:
        if self._timestamp is None or self.total_frames == 0:
            return "connecting"
        age = time.time() - self._timestamp
        if age <= LIVE_THRESHOLD:
            return "receiving"
        if age <= OFFLINE_THRESHOLD:
            return "stale"
        return "offline"
