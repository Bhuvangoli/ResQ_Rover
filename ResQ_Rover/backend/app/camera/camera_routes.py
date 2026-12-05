"""
FastAPI camera endpoints.

GET  /api/camera/stream   — MJPEG multipart stream; consumed by the React <img>
GET  /api/camera/status   — JSON stats for receiver, reassembler and frame store
GET  /api/camera/snapshot — Raw JPEG of the latest complete frame
POST /api/camera/capture  — Save current frame to storage snapshots
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
import time
from typing import AsyncGenerator

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse, FileResponse

from app.core.settings import settings
from app.realtime.connection_manager import manager

router = APIRouter(prefix="/api/camera", tags=["Camera"])

# Injected at startup via configure_camera()
_frame_store   = None
_udp_receiver  = None


def configure_camera(frame_store, udp_receiver) -> None:
    global _frame_store, _udp_receiver
    _frame_store   = frame_store
    _udp_receiver  = udp_receiver


# ---------------------------------------------------------------------------
# MJPEG generator
# ---------------------------------------------------------------------------

MJPEG_BOUNDARY = b"frame"
POLL_INTERVAL = 0.033   # Target ~30 fps


async def _mjpeg_generator(request: Request) -> AsyncGenerator[bytes, None]:
    """
    Yields MJPEG multipart chunks.

    Skips frames whose ID hasn't changed since the last yield so the client
    always receives the latest available frame without duplication.
    Exits cleanly when the client disconnects.
    """
    last_frame_id = None

    while True:
        if await request.is_disconnected():
            break

        frame = _frame_store.get_latest() if _frame_store else None

        if frame is not None and frame["frame_id"] != last_frame_id:
            last_frame_id = frame["frame_id"]
            jpeg = frame["jpeg"]
            yield (
                b"--" + MJPEG_BOUNDARY + b"\r\n"
                b"Content-Type: image/jpeg\r\n"
                b"Content-Length: " + str(len(jpeg)).encode() + b"\r\n"
                b"\r\n" +
                jpeg +
                b"\r\n"
            )

        await asyncio.sleep(POLL_INTERVAL)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.get("/stream", summary="Live MJPEG camera stream")
async def camera_stream(request: Request):
    """
    MJPEG multipart stream from the ESP32-CAM UDP broadcast receiver.
    Consume with an HTML <img src="/api/camera/stream"> element.
    """
    return StreamingResponse(
        _mjpeg_generator(request),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control":    "no-cache, no-store, must-revalidate",
            "Pragma":           "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/status", summary="Camera receiver and frame stats")
async def camera_status():
    receiver_stats = _udp_receiver.get_stats() if _udp_receiver else {"running": False}
    frame_stats    = _frame_store.get_stats()  if _frame_store  else {"has_frame": False, "status": "Offline"}
    return JSONResponse({
        "data": {
            "receiver": receiver_stats,
            "frames":   frame_stats,
        }
    })


@router.get("/snapshot", summary="Get the latest JPEG frame")
async def get_latest_snapshot():
    """Return the raw bytes of the latest complete JPEG frame."""
    frame = _frame_store.get_latest() if _frame_store else None
    if not frame or not frame.get("jpeg"):
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "NO_FRAME_AVAILABLE", "message": "No complete camera frame has been received yet."}}
        )
    return Response(content=frame["jpeg"], media_type="image/jpeg")


@router.post("/capture", summary="Save current frame as a permanent snapshot")
async def capture_snapshot():
    """Save the latest camera frame to snapshots storage and broadcast event."""
    frame = _frame_store.get_latest() if _frame_store else None
    if not frame or not frame.get("jpeg"):
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "NO_FRAME_AVAILABLE", "message": "Cannot capture snapshot — no camera frame available."}}
        )

    now = datetime.now(timezone.utc)
    filename = f"snapshot_{int(now.timestamp())}_{frame['frame_id']}.jpg"
    snapshot_dir = settings.storage_path / "images" / "snapshots"
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    file_path = snapshot_dir / filename

    file_path.write_bytes(frame["jpeg"])

    data = {
        "filename": filename,
        "filePath": str(file_path),
        "frameId": frame["frame_id"],
        "capturedAt": now.isoformat(),
        "sizeBytes": len(frame["jpeg"]),
    }

    await manager.broadcast("camera:snapshot", data)

    return JSONResponse(status_code=201, content={"data": data})


@router.get("/snapshots", summary="List saved snapshot files")
async def list_saved_snapshots():
    """List recently captured and saved snapshots from disk storage."""
    snapshot_dir = settings.storage_path / "images" / "snapshots"
    if not snapshot_dir.exists():
        return JSONResponse(content={"data": []})

    files = sorted(snapshot_dir.glob("*.jpg"), key=lambda f: f.stat().st_mtime, reverse=True)
    snapshots = [
        {
            "filename": f.name,
            "sizeBytes": f.stat().st_size,
            "capturedAt": datetime.fromtimestamp(f.stat().st_mtime, timezone.utc).isoformat(),
            "url": f"/api/camera/snapshots/{f.name}",
        }
        for f in files[:50]
    ]
    return JSONResponse(content={"data": snapshots})


@router.get("/snapshots/{filename}", summary="Get a saved snapshot file")
async def get_saved_snapshot(filename: str):
    """Serve a specific saved JPEG snapshot file."""
    safe_name = Path(filename).name
    file_path = settings.storage_path / "images" / "snapshots" / safe_name
    if not file_path.exists() or not file_path.is_file():
        return JSONResponse(
            status_code=404,
            content={"error": {"code": "NOT_FOUND", "message": f"Snapshot '{safe_name}' not found."}}
        )
    return FileResponse(file_path, media_type="image/jpeg")

