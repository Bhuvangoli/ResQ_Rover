"""
Motor control endpoint.

Controls rover mode and motor state.
Supported commands:
  GET/POST /api/motor?cmd=STOP
  GET/POST /api/motor?cmd=AUTO
"""
from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from app.realtime.connection_manager import manager

logger = logging.getLogger("resq_rover.motor")

router = APIRouter()

_wroom_state = None


def configure_motor_state(wroom_state) -> None:
    global _wroom_state
    _wroom_state = wroom_state


@router.api_route("/motor", methods=["GET", "POST"], summary="Rover motor control")
async def control_motor(cmd: str = Query("STOP", description="Motor command: STOP or AUTO")):
    cmd_clean = cmd.strip().upper()
    if cmd_clean not in ("STOP", "AUTO"):
        return JSONResponse(
            status_code=400,
            content={
                "error": {
                    "code": "INVALID_CMD",
                    "message": f"Invalid command '{cmd}'. Allowed commands: 'STOP', 'AUTO'.",
                }
            },
        )

    motors_running = (cmd_clean == "AUTO")

    if _wroom_state is not None:
        _wroom_state.set_mode(cmd_clean, motors_running)

    # Broadcast motor update to connected WebSocket clients
    await manager.broadcast("motor:command", {
        "cmd":           cmd_clean,
        "mode":          cmd_clean,
        "motorsRunning": motors_running,
    })

    logger.info("[MOTOR] Command executed: %s (motorsRunning=%s)", cmd_clean, motors_running)

    return {
        "status":        "ok",
        "cmd":           cmd_clean,
        "mode":          cmd_clean,
        "motorsRunning": motors_running,
    }
