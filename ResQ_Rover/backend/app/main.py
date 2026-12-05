"""
ResQ Rover FastAPI Application
-------------------------------
Startup, lifespan, CORS configuration and router registration.
"""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError

from app.core.errors import AppError, app_error_handler, generic_error_handler, _error_body
from app.core.logging_config import configure_logging, logger
from app.core.settings import settings
from app.db.database import init_db
from app.realtime.connection_manager import manager

# ---------------------------------------------------------------------------
# API routers
# ---------------------------------------------------------------------------
from app.api import (
    health,
    dashboard,
    devices,
    telemetry,
    alerts,
    missions,
    blueprints,
    observations,
    motor,
    diagnostics,
)
from app.api.websocket import router as ws_router

# Camera UDP receiver
from app.camera.frame_store import LatestFrameStore
from app.camera.udp_receiver import CameraUDPReceiver
from app.camera.camera_routes import router as camera_router, configure_camera

_camera_frame_store  = LatestFrameStore()
_camera_udp_receiver = CameraUDPReceiver(_camera_frame_store, port=settings.CAMERA_UDP_PORT)

# WROOM telemetry UDP receiver
from app.wroom.wroom_state import WroomState
from app.wroom.wroom_receiver import WroomUDPReceiver
from app.api.telemetry import configure_wroom_state
from app.api.motor import configure_motor_state
from app.api.diagnostics import configure_diagnostics

_wroom_state    = WroomState()
_wroom_receiver = WroomUDPReceiver(_wroom_state, port=settings.WROOM_UDP_PORT)


def _ingest_wroom_packet_sync(packet: dict, sender_ip: str):
    """Synchronous worker: saves real WROOM packet to SQLite DB and evaluates alerts."""
    from app.db.database import SessionLocal
    from app.schemas.telemetry import TelemetryIngest
    from app.services import telemetry_service, device_service, alert_service, mission_service

    device_id = str(packet.get("device") or "rover-01").strip()
    with SessionLocal() as db:
        device_service.upsert_device(db, device_id)
        active = mission_service.get_active_mission(db)
        mission_id = active.id if active else None

        distance_val = packet.get("distanceCm")
        if distance_val is not None:
            try:
                distance_val = float(distance_val)
                if distance_val < 0:
                    # Negative values indicate ultrasonic sensor timeout / out-of-range
                    distance_val = None
            except (ValueError, TypeError):
                distance_val = None

        gas_val = packet.get("gasRaw")
        if gas_val is not None:
            try:
                gas_val = int(round(float(gas_val)))
            except (ValueError, TypeError):
                gas_val = None

        rssi_val = packet.get("rssiDbm")
        if rssi_val is not None:
            try:
                rssi_val = float(rssi_val)
            except (ValueError, TypeError):
                rssi_val = None

        seq_val = packet.get("sensorReadings")
        if seq_val is not None:
            try:
                seq_val = int(seq_val)
            except (ValueError, TypeError):
                seq_val = None

        ingest_payload = TelemetryIngest(
            deviceId=device_id,
            distanceCm=distance_val,
            mq2Raw=gas_val,
            motionDetected=bool(packet.get("pirMotion")),
            rssiDbm=rssi_val,
            sequence=seq_val,
            temperatureC=float(packet["temperatureC"]) if packet.get("temperatureC") is not None else None,
            sensorStatus={
                "wifiConnected": bool(packet.get("wifiConnected")),
                "motorsRunning": bool(packet.get("motorsRunning")),
                "mode": str(packet.get("mode") or "STOP"),
                "gasVoltage": float(packet["gasVoltage"]) if packet.get("gasVoltage") is not None else None,
                "sensorReadings": seq_val,
                "senderIp": sender_ip,
            }
        )
        record, is_dup = telemetry_service.ingest(db, ingest_payload, source_mode="real", mission_id=mission_id)

        telem_dict = {
            "temperature_c": record.temperature_c,
            "mq2_raw": record.mq2_raw,
            "distance_cm": record.distance_cm,
            "motion_detected": record.motion_detected,
            "battery_percent": record.battery_percent,
        }
        new_alerts = alert_service.evaluate_and_store(db, telem_dict, mission_id, device_id)
        alert_service.auto_resolve_alerts(db, device_id, telem_dict)
        return record, is_dup, new_alerts


# ---------------------------------------------------------------------------
# Application lifespan (startup / shutdown)
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    logger.info("ResQ Rover backend starting up.")

    # Ensure storage subdirectories exist
    for sub in ("blueprints", "images/snapshots", "recordings", "exports", "logs"):
        (settings.storage_path / sub).mkdir(parents=True, exist_ok=True)

    # Initialize in-memory SQLite schema
    init_db()
    logger.info("In-memory SQLite schema initialized.")

    # Configure submodules with state references
    configure_camera(_camera_frame_store, _camera_udp_receiver)
    configure_wroom_state(_wroom_state)
    configure_motor_state(_wroom_state)
    configure_diagnostics(_wroom_state, _camera_frame_store, _camera_udp_receiver)

    # Start simulator ONLY if explicitly enabled
    simulator_task = None
    if settings.HARDWARE_MODE == "simulation":
        from app.simulator.simulator import run_simulator
        simulator_task = asyncio.create_task(run_simulator())
        logger.warning("[WARNING] Hardware simulator started (HARDWARE_MODE=simulation). Simulated data active.")
    else:
        logger.info("[HARDWARE] Real hardware mode active (HARDWARE_MODE=%s). Simulator disabled.", settings.HARDWARE_MODE)

    # Start camera UDP receiver
    if settings.CAMERA_UDP_ENABLED:
        _camera_udp_receiver.start()
        logger.info("[SYSTEM] Camera UDP receiver started on port %d.", settings.CAMERA_UDP_PORT)
    else:
        logger.info("[SYSTEM] Camera UDP receiver disabled (CAMERA_UDP_ENABLED=False).")

    # Start WROOM telemetry UDP receiver
    if settings.WROOM_UDP_ENABLED:
        _event_loop = asyncio.get_event_loop()

        async def _broadcast_wroom(packet: dict, sender_ip: str) -> None:
            # 1. Ingest real packet into DB and alert engine on worker thread
            record, is_dup, new_alerts = await asyncio.to_thread(_ingest_wroom_packet_sync, packet, sender_ip)

            # 2. Broadcast unified real telemetry event
            await manager.broadcast("telemetry:update", {
                "recordId":       record.id,
                "deviceId":       record.device_id,
                "receivedAt":     record.received_at.isoformat(),
                "temperatureC":   record.temperature_c,
                "mq2Raw":         record.mq2_raw,
                "gasVoltage":     packet.get("gasVoltage"),
                "distanceCm":     record.distance_cm,
                "motionDetected": record.motion_detected,
                "motorsRunning":  packet.get("motorsRunning"),
                "mode":           packet.get("mode"),
                "wifiConnected":  packet.get("wifiConnected"),
                "batteryPercent": record.battery_percent,
                "rssiDbm":        record.rssi_dbm,
                "sensorReadings": packet.get("sensorReadings"),
                "sourceMode":     "real",
                "isDuplicate":    is_dup,
            })

            # 3. Broadcast WROOM-specific hardware telemetry envelope
            await manager.broadcast("wroom:update", {
                "device":         packet.get("device"),
                "wifiConnected":  packet.get("wifiConnected"),
                "rssiDbm":        packet.get("rssiDbm"),
                "motorsRunning":  packet.get("motorsRunning"),
                "mode":           packet.get("mode"),
                "distanceCm":     packet.get("distanceCm"),
                "pirMotion":      packet.get("pirMotion"),
                "gasRaw":         packet.get("gasRaw"),
                "gasVoltage":     packet.get("gasVoltage"),
                "sensorReadings": packet.get("sensorReadings"),
                "freshness":      _wroom_state.get_freshness(),
                "packetRate":     _wroom_state.get_packet_rate(),
                "senderIp":       sender_ip,
            })

            # 4. Broadcast device status
            await manager.broadcast("device:status", {
                "deviceId":   record.device_id,
                "status":     "online",
                "lastSeenAt": record.received_at.isoformat(),
                "rssiDbm":    record.rssi_dbm,
                "sourceMode": "real",
            })

            # 5. Broadcast any new alerts
            for alert in new_alerts:
                await manager.broadcast("alert:created", {
                    "id":          alert.id,
                    "ruleId":      alert.rule_id,
                    "severity":    alert.severity,
                    "title":       alert.title,
                    "description": alert.description,
                    "deviceId":    alert.device_id,
                    "missionId":   alert.mission_id,
                    "status":      alert.status,
                    "createdAt":   alert.created_at.isoformat(),
                    "sourceMode":  "real",
                })

        _wroom_receiver._on_valid_packet = _broadcast_wroom
        _wroom_receiver.start(loop=_event_loop)
        logger.info("[SYSTEM] WROOM UDP receiver started on port %d.", settings.WROOM_UDP_PORT)
    else:
        logger.info("[SYSTEM] WROOM UDP receiver disabled (WROOM_UDP_ENABLED=False).")

    yield

    # Shutdown
    if simulator_task:
        from app.simulator.simulator import stop_simulator
        stop_simulator()
        simulator_task.cancel()
        try:
            await simulator_task
        except asyncio.CancelledError:
            pass

    # Stop camera UDP receiver
    if settings.CAMERA_UDP_ENABLED:
        _camera_udp_receiver.stop()
        logger.info("[SYSTEM] Camera UDP receiver stopped.")

    # Stop WROOM UDP receiver
    if settings.WROOM_UDP_ENABLED:
        _wroom_receiver.stop()
        logger.info("[SYSTEM] WROOM UDP receiver stopped.")

    logger.info("ResQ Rover backend shut down.")


# ---------------------------------------------------------------------------
# Application factory
# ---------------------------------------------------------------------------
app = FastAPI(
    title="ResQ Rover API",
    description=(
        "Local backend for the ResQ Rover reconnaissance rover dashboard. "
        "Provides live telemetry ingestion from ESP32-WROOM (UDP 4211), "
        "video reassembly from ESP32-CAM (UDP 4210), real-time WebSocket events, "
        "mission management, alert evaluation and motor control."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Exception handlers
# ---------------------------------------------------------------------------
app.add_exception_handler(AppError, app_error_handler)
app.add_exception_handler(Exception, generic_error_handler)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    import json as _json
    try:
        safe_details = _json.loads(_json.dumps(exc.errors(), default=str))
    except Exception:
        safe_details = str(exc.errors())
    return JSONResponse(
        status_code=422,
        content=_error_body(
            "VALIDATION_ERROR",
            "Request validation failed.",
            details=safe_details,
        ),
    )


# ---------------------------------------------------------------------------
# Router registration
# ---------------------------------------------------------------------------
API_PREFIX = "/api"

app.include_router(health.router, prefix=API_PREFIX, tags=["Health"])
app.include_router(dashboard.router, prefix=API_PREFIX, tags=["Dashboard"])
app.include_router(devices.router, prefix=API_PREFIX, tags=["Devices"])
app.include_router(telemetry.router, prefix=API_PREFIX, tags=["Telemetry"])
app.include_router(motor.router, prefix=API_PREFIX, tags=["Motor"])
app.include_router(diagnostics.router, prefix=API_PREFIX, tags=["Diagnostics"])
app.include_router(alerts.router, prefix=API_PREFIX, tags=["Alerts"])
app.include_router(missions.router, prefix=API_PREFIX, tags=["Missions"])
app.include_router(blueprints.router, prefix=API_PREFIX, tags=["Blueprints"])
app.include_router(observations.router, prefix=API_PREFIX, tags=["Observations"])
app.include_router(ws_router, prefix=API_PREFIX, tags=["WebSocket"])
app.include_router(camera_router, tags=["Camera"])   # already has /api/camera prefix
