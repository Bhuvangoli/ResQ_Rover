# ResQ Rover --- Product Requirements Documents

This folder contains the updated implementation PRDs for ResQ Rover. They
are intended to be used as context for developers and coding agents.

## Documents

1. `PRD_OVERVIEW.md` --- product scope, goals, architecture, milestones and
   global constraints.
2. `FRONTEND_PRD.md` --- React + Vite dashboard, Tailwind CSS, components,
   REST/WebSocket integration, Recharts and acceptance criteria.
3. `BACKEND_PRD.md` --- Python/FastAPI API, Pydantic validation, SQLAlchemy
   2.x, in-memory SQLite, WebSockets, rules engine and tests.
4. `VISION_PRD.md` --- camera integration, image handling, optional OpenCV
   and optional future YOLO.
5. `STORAGE_DATABASE_PRD.md` --- SQLAlchemy models, in-memory SQLite schema,
   local file storage, exports and lifecycle limitations.
6. `INTEGRATION_COMMUNICATION_PRD.md` --- ESP32-to-server contracts, camera
   integration, transport and compatibility plan.
7. `CODING_AGENT_INSTRUCTIONS.md` --- mandatory stack, project layout,
   dependencies, commands and implementation order.

The archive contains this README plus seven component PRDs (eight Markdown
documents total).

## Authoritative technology stack

- Frontend: React.js + Vite.
- Styling: Tailwind CSS.
- Backend: Python + FastAPI.
- ORM: SQLAlchemy 2.x.
- Database: in-memory SQLite (`sqlite+pysqlite:///:memory:`).
- Real-time: FastAPI WebSockets.
- Image processing: OpenCV optional.
- Object detection: YOLO optional future enhancement.
- Charts: Recharts.
- Rover mapping/visualization: SVG / HTML Canvas.

SQLAlchemy is the ORM, not the database. Do not use Node.js/Express as the
backend and do not add PostgreSQL, MongoDB, MySQL or another persistent
database without a separately approved decision. Node/npm may be used only
for the React/Vite frontend toolchain.

## Important database lifecycle limitation

The selected in-memory SQLite database exists only for the lifetime of the
backend process. All database rows (missions, telemetry, alerts, devices and
media metadata) are lost when the backend exits or restarts. Binary assets
such as uploaded plans and snapshots are stored separately under `storage/`
and may remain on disk, potentially without metadata after a restart. This
prototype stack does not provide durable mission history. Do not silently
replace in-memory SQLite with a database file.

## How to use these PRDs

- Give the coding agent `PRD_OVERVIEW.md` and
  `CODING_AGENT_INSTRUCTIONS.md` first.
- Then give it the PRD for the component being implemented.
- Ask it to inspect the existing repository before editing anything.
- Implement one milestone at a time and run acceptance checks before
  proceeding.
- Do not ask an agent to invent hardware pin assignments or assume firmware
  capabilities that are not present.

## Current workspace layout

```text
TBP_Project/
├── ResQ_Rover/
│   ├── frontend/
│   ├── backend/
│   ├── vision/       # optional
│   ├── storage/      # media/exports/logs; no database file
│   └── README.md
└── TBP_Project/      # existing PlatformIO ESP32-CAM firmware
```

The existing ESP32-CAM project is separate from the new software workspace.
Keep it intact unless a specific firmware change is approved.

## Important current hardware/firmware observation

The supplied PlatformIO project targets `board = esp32cam` and currently:
- initializes the camera using `PIXFORMAT_RGB565` at VGA resolution;
- mounts the SD card;
- listens for the text command `CAPTURE` over UART1 RX GPIO 13 at
  115200 baud;
- saves captured frame buffers as `.rgb565` files on the camera's SD card;
- does **not currently expose an HTTP/MJPEG live stream**;
- does **not currently send captured image bytes or filenames to the server**.

Therefore, live video and remote image retrieval are integration work, not
existing capabilities. Show an honest camera unavailable state until a
compatible transport is implemented and tested. An RGB565 file is not an
MP4 video.

## Global safety and accuracy rules

- This is a prototype situational-awareness aid, not a certified life-safety
  system.
- Never display "safe to enter" based only on these sensors or a calculated
  score.
- MQ-2 raw ADC readings are not calibrated gas concentration or toxic-gas
  ppm. Display raw/relative readings unless a documented calibration process
  and suitable sensor are provided.
- A motion/PIR event is not proof that a human is present or needs rescue.
- Do not infer exact rover position from obstacle distance alone. Map
  positions require a known pose source, manual waypoint placement or a
  documented localization method.
- Label thresholds, units, confidence and sensor health clearly. Missing or
  stale readings must not be shown as current.
- Keep control commands disabled until command path, acknowledgement and
  emergency-stop behavior are tested.
