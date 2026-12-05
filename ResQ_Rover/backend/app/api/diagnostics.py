"""
Live Hardware & System Diagnostics endpoint.

Provides real, measured operational statistics calculated directly from
incoming UDP datagrams, reassembled frames, and backend connectivity.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse

router = APIRouter()

_wroom_state = None
_frame_store = None
_camera_receiver = None


def configure_diagnostics(wroom_state, frame_store, camera_receiver) -> None:
    global _wroom_state, _frame_store, _camera_receiver
    _wroom_state     = wroom_state
    _frame_store     = frame_store
    _camera_receiver = camera_receiver


@router.get("/diagnostics", summary="Live data and UDP pipeline diagnostics")
async def get_diagnostics():
    wroom_diag = _wroom_state.get_status() if _wroom_state else {
        "status": "Offline", "freshness": "offline", "last_received_at": None,
        "last_packet_age_seconds": None, "packet_rate": 0.0, "packets_received": 0,
        "invalid_packets": 0, "last_sender": None, "has_data": False,
        "mode": "STOP", "motors_running": False
    }

    camera_diag = _frame_store.get_stats() if _frame_store else {
        "status": "Offline", "freshness": "offline", "last_frame_timestamp": None,
        "last_frame_age_seconds": None, "frame_rate": 0.0, "total_frames": 0,
        "has_frame": False
    }

    cam_rec_diag = _camera_receiver.get_stats() if _camera_receiver else {
        "running": False, "packets_received": 0, "frames_discarded": 0,
        "invalid_packets": 0, "packet_rate": 0.0, "port": 4210
    }

    last_telemetry_iso = None
    if wroom_diag.get("last_received_at"):
        last_telemetry_iso = datetime.fromtimestamp(wroom_diag["last_received_at"], tz=timezone.utc).isoformat()

    last_camera_iso = None
    if camera_diag.get("last_frame_timestamp"):
        last_camera_iso = datetime.fromtimestamp(camera_diag["last_frame_timestamp"], tz=timezone.utc).isoformat()

    return JSONResponse({
        "data": {
            "backendApi": "Connected",
            "wroom": {
                "status":                  wroom_diag.get("status", "Offline"),
                "freshness":               wroom_diag.get("freshness", "offline"),
                "lastPacketTimestamp":     wroom_diag.get("last_received_at"),
                "lastPacketIso":           last_telemetry_iso,
                "lastPacketAgeSeconds":    wroom_diag.get("last_packet_age_seconds"),
                "packetRate":              wroom_diag.get("packet_rate", 0.0),
                "packetsReceived":         wroom_diag.get("packets_received", 0),
                "invalidPackets":          wroom_diag.get("invalid_packets", 0),
                "lastSender":              wroom_diag.get("last_sender"),
                "mode":                    wroom_diag.get("mode", "STOP"),
                "motorsRunning":           wroom_diag.get("motors_running", False),
            },
            "camera": {
                "status":                  camera_diag.get("status", "Offline"),
                "freshness":               camera_diag.get("freshness", "offline"),
                "lastFrameTimestamp":      camera_diag.get("last_frame_timestamp"),
                "lastFrameIso":            last_camera_iso,
                "lastFrameAgeSeconds":     camera_diag.get("last_frame_age_seconds"),
                "frameRate":               camera_diag.get("frame_rate", 0.0),
                "totalFrames":             camera_diag.get("total_frames", 0),
                "receiverRunning":         cam_rec_diag.get("running", False),
                "udpPacketsReceived":      cam_rec_diag.get("packets_received", 0),
                "packetRate":              cam_rec_diag.get("packet_rate", 0.0),
                "framesDiscarded":         cam_rec_diag.get("frames_discarded", 0),
                "invalidPackets":          cam_rec_diag.get("invalid_packets", 0),
            }
        }
    })
