# ResQ Rover

**A reconnaissance rover monitoring and situational-awareness platform for hazardous or difficult-to-access environments.**

ResQ Rover combines a rover-side hardware system, a Python/FastAPI backend, and a React web dashboard. It is designed to help an operator observe environmental telemetry, review camera availability, record findings on a building floor plan, manage missions, and respond to sensor alerts from a single interface.

> **Project status:** The software dashboard and simulator are implemented. The supplied ESP32-CAM firmware currently supports camera capture to a microSD card and a simple UART `CAPTURE` command. Full sensor telemetry transport, live camera streaming, and rover motor control are not implemented in the supplied firmware. See [Hardware status and limitations](#hardware-status-and-limitations).

---

## Contents

- [1. What is ResQ Rover?](#1-what-is-resq-rover)
- [2. Why is it used?](#2-why-is-it-used)
- [3. Main capabilities](#3-main-capabilities)
- [4. System architecture](#4-system-architecture)
- [5. Technology stack](#5-technology-stack)
- [6. Hardware components](#6-hardware-components)
- [7. Software prerequisites](#7-software-prerequisites)
- [8. Installation and setup](#8-installation-and-setup)
- [9. Running the application](#9-running-the-application)
- [10. Hardware and telemetry integration](#10-hardware-and-telemetry-integration)
- [11. Firmware setup](#11-firmware-setup)
- [12. API and real-time communication](#12-api-and-real-time-communication)
- [13. Testing and production build](#13-testing-and-production-build)
- [14. Project structure](#14-project-structure)
- [15. Configuration reference](#15-configuration-reference)
- [16. Hardware status and limitations](#16-hardware-status-and-limitations)
- [17. Safety and deployment notes](#17-safety-and-deployment-notes)
- [18. Further documentation](#18-further-documentation)

---

## 1. What is ResQ Rover?

ResQ Rover is a prototype **rover monitoring and operations dashboard** intended for reconnaissance in environments that may be hazardous, obstructed, or difficult for people to enter.

The system is organized around three parts:

1. **Rover and hardware layer** — an ESP32-CAM camera controller and the sensor/controller hardware intended to provide environmental and device telemetry.
2. **Backend layer** — a Python 3 and FastAPI service that validates incoming readings, tracks devices and missions, evaluates alert rules, stores records, and broadcasts updates.
3. **Operator dashboard** — a React web application that presents live readings, alerts, mission information, camera status, and observations on a building plan.

The software can be run in simulation mode without a physical rover. This makes it possible to develop and demonstrate the dashboard before all hardware communication paths are integrated.

## 2. Why is it used?

In a reconnaissance scenario, an operator may need information from an area without immediately entering it. A rover-mounted sensing platform can help collect observations from a remote or difficult-to-access location.

ResQ Rover is intended to bring the available information into one operator interface:

- View environmental readings such as temperature and raw gas/smoke sensor output.
- Monitor proximity/distance and PIR motion events.
- Review device connectivity, battery information, and signal strength when supplied by hardware.
- Receive alerts when configured prototype thresholds are crossed.
- Organize activity into missions.
- Mark observations manually on an uploaded building floor plan.
- Review telemetry history and export mission records.
- Demonstrate the software with clearly identified simulated data when hardware is unavailable.

**Important:** ResQ Rover is a prototype situational-awareness aid. Its alerts are not certified life-safety decisions and must not replace professional instruments, procedures, or human assessment.

## 3. Main capabilities

| Area | Capability |
|---|---|
| Overview | Dashboard summary, latest sensor readings, sparklines, mission information, and alerts |
| Live monitoring | Temperature, MQ-2 raw ADC, distance, and motion readings with charts |
| Camera | Camera connection/status panel and stream test interface |
| Building map | Upload PNG/JPEG floor plans and add observation markers |
| Alerts | Review, filter, and acknowledge alerts with an operator name |
| Missions | Create, start, stop, and review missions |
| History and export | Retrieve telemetry history and export mission data as CSV or JSON |
| Device status | Track device presence, last-seen time, battery, and signal information when available |
| Simulation | Generate clearly labeled demo telemetry without physical hardware |
| Real-time updates | Push telemetry and operational events to the dashboard over WebSockets |

### Dashboard pages

The frontend includes the following pages:

- **Overview**
- **Live Monitoring**
- **Camera**
- **Building Map**
- **Alerts**
- **Missions**
- **Settings**

---

## 4. System architecture

```text
        PHYSICAL ROVER / HARDWARE                         OPERATOR
  ┌────────────────────────────────────┐       ┌────────────────────────────┐
  │ ESP32-CAM                          │       │ React 18 + Vite Dashboard  │
  │  - OV2640-compatible camera        │       │  - Overview                │
  │  - RGB565 VGA capture               │       │  - Live Monitoring         │
  │  - microSD image storage            │       │  - Camera status           │
  │  - UART1 RX: GPIO 13, 115200 baud   │       │  - Building Map            │
  └────────────────────────────────────┘       │  - Alerts / Missions       │
                                               │  - Settings                │
  ┌────────────────────────────────────┐       └─────────────┬──────────────┘
  │ Sensor / rover controller          │                     │
  │  - Temperature sensor               │                     │ REST + WebSocket
  │  - MQ-2 gas/smoke sensor            │                     │
  │  - Distance sensor                  │                     ▼
  │  - PIR motion sensor                 │       ┌────────────────────────────┐
  │  - Battery / communications data    │──────▶│ Python 3 + FastAPI         │
  │  - Motor hardware (future)           │ HTTP  │  - REST API                │
  └────────────────────────────────────┘  POST  │  - Pydantic validation     │
                                               │  - Telemetry services      │
  ┌────────────────────────────────────┐       │  - Alert / mission logic   │
  │ Simulation mode                    │──────▶│  - WebSocket manager       │
  │  - Synthetic sensor readings       │       └─────────────┬──────────────┘
  │  - Same backend ingestion pipeline  │                     │
  └────────────────────────────────────┘                     ▼
                                               ┌────────────────────────────┐
                                               │ SQLAlchemy 2.x + SQLite    │
                                               │ In-memory prototype DB     │
                                               └────────────────────────────┘
```

The sensor/controller block above describes the **telemetry interface expected by the software**. The supplied ESP32-CAM firmware does not currently read those sensors or send telemetry to the backend.

### Data flow

1. In simulation mode, the backend simulator generates readings. In real mode, a hardware adapter or gateway must submit readings to `POST /api/telemetry`.
2. FastAPI validates the request using Pydantic schemas.
3. Backend services update device and telemetry records, associate readings with an active mission when applicable, and evaluate alert rules.
4. The backend broadcasts events through its WebSocket connection manager.
5. The React dashboard receives events and updates the relevant cards, charts, alerts, and status indicators.

Both simulation and real telemetry use the same backend service and WebSocket event pipeline.

---

## 5. Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, Vite 5, JavaScript |
| Styling | Tailwind CSS 3 |
| Charts | Recharts |
| Icons | Lucide React |
| Routing | React Router |
| Backend | Python 3.13, FastAPI |
| API validation | Pydantic v2 |
| ORM | SQLAlchemy 2.x |
| Database | SQLite in-memory database using `StaticPool` |
| Real-time communication | FastAPI WebSockets and browser-native WebSocket API |
| Firmware | ESP32 Arduino framework, PlatformIO |
| Camera firmware libraries | `esp_camera`, `FS`, `SD_MMC` |
| Optional computer vision | OpenCV; YOLO is optional and disabled by default |
| Backend tests | pytest, FastAPI TestClient |
| Frontend tests | Vitest, Testing Library |

---

## 6. Hardware components

The project files describe the expected sensor data and include an ESP32-CAM firmware project. They do **not** provide a complete verified bill of materials, exact sensor part numbers, full wiring diagram, motor driver model, or power-system specification. The list below therefore separates confirmed hardware from hardware expected for a complete rover.

### 6.1 Hardware confirmed by the supplied firmware

| Component | Purpose | Evidence / status |
|---|---|---|
| ESP32-CAM development board (`esp32cam` PlatformIO target) | Camera controller and UART command receiver | Present in firmware project |
| OV2640-compatible camera module | Captures VGA frames | Configured by `esp_camera` firmware |
| microSD card | Stores captured image data | Firmware mounts SD_MMC and writes image files |
| UART serial connection | Receives the `CAPTURE` command | UART1 RX on GPIO 13, 115200 baud, 8-N-1 |
| USB-to-serial/programming interface | Firmware upload and serial monitoring, depending on the ESP32-CAM board | Needed for development/programming; exact adapter is not specified in the project |

The camera firmware configures `PIXFORMAT_RGB565`, VGA frame size, and one frame buffer. Captures are saved on the SD card as `.rgb565` files. The current firmware does not provide an HTTP/MJPEG stream or upload images to the backend.

### 6.2 Sensor hardware expected by the software

The dashboard and telemetry schema support the following sensor categories:

| Sensor / module category | Data used by ResQ Rover | Notes |
|---|---|---|
| Temperature sensor | `temperatureC` in degrees Celsius | Exact sensor model and interface are not specified |
| MQ-2 gas/smoke sensor module | `mq2Raw` raw ADC reading | Displayed as raw ADC; not calibrated to ppm |
| Distance sensor (ultrasonic category in the PRD/UI) | `distanceCm` in centimetres | Exact model and wiring are not specified |
| PIR motion sensor | `motionDetected` boolean | Indicates motion activity; it does not identify a person |
| Battery monitoring circuit / voltage measurement | `batteryPercent`, optionally `batteryVoltage` | Exact battery chemistry and measurement circuit are not specified |
| Wireless/network interface or gateway | `rssiDbm` and telemetry transport | Actual transport and hardware configuration must be confirmed |

These sensor categories are part of the software data contract. They are **not implemented in the supplied `ESP32-CAM` firmware source**. A separate ESP32 DevKit or another suitable sensor controller/gateway may be needed because the ESP32-CAM camera and SD-card pin assignments occupy many GPIO pins.

### 6.3 Mobility hardware for a physical rover

A mobile rover platform will also require suitable mechanical and electrical components, for example:

- Rover chassis and wheels/tracks.
- DC gear motors or the selected drive motors.
- A compatible motor driver.
- A suitable battery and regulated power distribution.
- Wiring, connectors, mounting hardware, and an emergency stop arrangement.

The supplied project files do not identify exact models, ratings, wiring, or a verified motor-control protocol for these parts. Select them only after confirming motor voltage/current, controller pins, power requirements, and the intended fail-safe design.

### 6.4 Development computer

A computer is required to run the backend and dashboard:

- Windows, Linux, or macOS computer.
- Python 3.13 recommended for the current backend.
- Node.js 18 or later and npm.
- PlatformIO (VS Code extension or PlatformIO CLI) for firmware work.
- USB programming/serial hardware compatible with the selected ESP32-CAM board.

### 6.5 Hardware wiring cautions

- Do not assume that spare ESP32-CAM GPIO pins are available; camera and SD interfaces use many pins.
- The current UART firmware configures **RX GPIO 13 only**, at **115200 baud**, with no UART TX pin.
- Use compatible 3.3 V UART logic and a common ground when connecting an external controller. Do not apply 5 V logic directly to ESP32 GPIO.
- Confirm the exact ESP32-CAM board revision, pinout, power requirements, and SD-card configuration before wiring.
- Do not connect motors directly to ESP32 GPIO pins. Use a correctly rated motor driver and power stage.
- Do not enable movement commands until command acknowledgement, timeout, emergency-stop, and stop-on-disconnect behaviour have been implemented and tested.

---

## 7. Software prerequisites

Install the following before setting up the application:

| Software | Version |
|---|---|
| Python | 3.13 recommended; project guide specifies Python 3.10+ |
| pip | Current version |
| Node.js | 18 or later |
| npm | Included with Node.js |
| Git | Recommended |
| PlatformIO | Only required for ESP32 firmware development |

Check your installations:

```bash
python --version
pip --version
node --version
npm --version
```

On some systems, use `python3` instead of `python`.

---

## 8. Installation and setup

### 8.1 Get the project

Open a terminal in the directory containing the `ResQ_Rover` folder.

The application folders are:

```text
ResQ_Rover/
├── backend/
├── frontend/
├── docs/
├── README.md
└── ...
```

### 8.2 Set up the backend

Open a terminal:

```bash
cd ResQ_Rover/backend
```

Create a Python virtual environment:

```bash
python -m venv .venv
```

Activate it.

**Windows PowerShell:**

```powershell
.venv\Scripts\Activate.ps1
```

If PowerShell blocks activation, use an approved local execution-policy setting or activate the environment from Command Prompt:

```bat
.venv\Scripts\activate.bat
```

**macOS / Linux:**

```bash
source .venv/bin/activate
```

Install Python dependencies:

```bash
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Create the environment file.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**

```bash
cp .env.example .env
```

For a first run, keep the default setting:

```env
HARDWARE_MODE=simulation
```

Start the backend:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The backend should now be available at:

- API base: `http://127.0.0.1:8000`
- Interactive API documentation: `http://127.0.0.1:8000/docs`
- OpenAPI schema: `http://127.0.0.1:8000/openapi.json`
- Health check: `http://127.0.0.1:8000/api/health`

Keep this terminal open while using the application.

### 8.3 Set up the frontend

Open a **second terminal**:

```bash
cd ResQ_Rover/frontend
```

Install dependencies:

```bash
npm install
```

Start the Vite development server:

```bash
npm run dev
```

Open the dashboard:

`http://localhost:5173`

The Vite development configuration proxies `/api` and WebSocket traffic to the backend at `http://127.0.0.1:8000`.

### 8.4 Confirm that the application is running

1. Confirm the backend terminal shows that the FastAPI application has started.
2. Open `http://127.0.0.1:8000/api/health` and confirm the health response.
3. Open `http://localhost:5173`.
4. In the default simulation mode, wait for simulated telemetry to appear.
5. Confirm the dashboard identifies demo readings as simulated.

---

## 9. Running the application

### Simulation mode (recommended for first run)

In `backend/.env`:

```env
HARDWARE_MODE=simulation
```

The simulator generates readings approximately every two seconds (about 0.5 Hz). Simulated telemetry is labeled with `sourceMode: "simulated"` so that demo readings are not confused with physical sensor data.

No physical rover is required for dashboard development or demonstration.

### Real hardware mode

When a real hardware telemetry adapter or gateway is ready, change:

```env
HARDWARE_MODE=real
```

Restart the backend after changing the environment variable.

In this mode, the simulator is disabled. The backend accepts real telemetry through `POST /api/telemetry`. If no hardware sends readings, the device will appear offline or stale according to the configured threshold.

**Changing this setting does not automatically make the current ESP32-CAM firmware send sensor data.** The hardware-side telemetry transport still needs to be implemented and tested.

---

## 10. Hardware and telemetry integration

### 10.1 Telemetry endpoint

The first integration path is HTTP:

```text
POST http://<backend-host>:8000/api/telemetry
Content-Type: application/json
```

Example request:

```json
{
  "deviceId": "rover-01",
  "timestamp": "2026-11-13T16:00:00.000Z",
  "sequence": 1042,
  "temperatureC": 42.5,
  "mq2Raw": 1850,
  "distanceCm": 120.0,
  "motionDetected": true,
  "batteryPercent": 78.0,
  "batteryVoltage": 3.85,
  "rssiDbm": -62.0,
  "sensorStatus": {
    "temperature": "ok",
    "mq2": "ok",
    "distance": "ok",
    "pir": "ok"
  }
}
```

Only `deviceId` is required by the current telemetry contract. Other fields are optional; omit fields that the hardware cannot measure. Do not fabricate readings.

| Field | Meaning |
|---|---|
| `deviceId` | Unique device identifier |
| `timestamp` | Device timestamp in ISO-8601 format, preferably UTC |
| `sequence` | Monotonically increasing sequence number for duplicate detection |
| `temperatureC` | Temperature in °C |
| `mq2Raw` | Raw MQ-2 ADC reading, not ppm |
| `distanceCm` | Distance in cm |
| `motionDetected` | PIR motion state |
| `batteryPercent` | Battery percentage, 0–100 |
| `batteryVoltage` | Battery voltage, when measured |
| `rssiDbm` | Wireless signal strength in dBm |
| `sensorStatus` | Optional sensor health/status information |

A successful ingestion returns an acceptance result, record ID, server time, timestamp source, and duplicate status.

### 10.2 USB serial alternative

A serial-to-backend adapter may be used if Wi-Fi or direct HTTP is not available. The documented proposed format is:

- UTF-8 JSON.
- One JSON object per line, terminated by `\n`.
- 115200 baud, 8-N-1, subject to confirmation against the actual connected controller.
- Robust handling of partial lines, malformed JSON, and disconnect/reconnect events.

The serial adapter is not included as a completed integration in the current backend. Confirm the actual serial port, controller, framing, and wiring before implementing it.

### 10.3 Camera integration

The current camera firmware:

1. Initializes an OV2640-compatible camera.
2. Captures VGA frames in RGB565 format.
3. Mounts the microSD card.
4. Saves captures as `/IMG_0001.rgb565`, `/IMG_0002.rgb565`, and so on.
5. Listens for the `CAPTURE` command on UART1 RX GPIO 13 at 115200 baud.

It does **not** currently:

- Host an HTTP or MJPEG stream.
- Send snapshots to the FastAPI backend.
- Provide a browser-ready camera URL.
- Send camera frames through the telemetry WebSocket.

A tested camera transfer method (for example, an HTTP MJPEG stream or JPEG snapshot transfer) must be implemented before live viewing can be enabled. Do not assume a camera stream URL.

### 10.4 Motor control

Motor commands are deliberately disabled in the current prototype. Before implementing them, confirm the motor driver and wiring, define command acknowledgements and expiry, and test emergency-stop and stop-on-communication-loss behaviour.

---

## 11. Firmware setup

The firmware project is in the repository-level `TBP_Project/` directory, alongside (not inside) `ResQ_Rover/`:

```text
repository-root/
├── ResQ_Rover/       # This software project and README
└── TBP_Project/      # PlatformIO firmware project
    ├── platformio.ini
    └── src/
        ├── main.cpp
        └── main.txt
```

From the `ResQ_Rover/` directory, open the firmware project with `cd ../TBP_Project`.

The PlatformIO configuration uses:

- Platform: `espressif32`
- Board: `esp32cam`
- Framework: Arduino
- Upload speed: 115200
- Serial monitor speed: 115200

### Build and upload

1. Install Visual Studio Code and the PlatformIO IDE extension, or install PlatformIO Core.
2. Open the `TBP_Project` firmware directory (the directory containing `platformio.ini`).
3. Connect the ESP32-CAM using a compatible programming interface.
4. Confirm the board pinout, boot mode, and power supply.
5. Build the firmware.
6. Upload it to the board.
7. Open the serial monitor at 115200 baud.

Using PlatformIO CLI from the firmware directory:

```bash
pio run
pio run --target upload
pio device monitor --baud 115200
```

The firmware waits for the line command `CAPTURE` on UART1 RX GPIO 13. The current firmware is a camera capture controller, not a complete rover sensor/motor controller.

---

## 12. API and real-time communication

### Main REST endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Backend and database health |
| `GET` | `/api/dashboard` | Dashboard snapshot |
| `GET` | `/api/devices` | Device list and status |
| `GET` | `/api/telemetry/latest` | Latest readings |
| `GET` | `/api/telemetry/history` | Telemetry history |
| `POST` | `/api/telemetry` | Ingest a reading |
| `GET` | `/api/alerts` | List/filter alerts |
| `POST` | `/api/alerts/{id}/acknowledge` | Acknowledge an alert |
| `GET` | `/api/missions` | List missions |
| `POST` | `/api/missions` | Create a mission |
| `GET` | `/api/missions/{id}` | Get mission details |
| `POST` | `/api/missions/{id}/start` | Start a mission |
| `POST` | `/api/missions/{id}/stop` | Stop/complete a mission |
| `GET` | `/api/missions/{id}/export` | Export mission data as CSV or JSON |
| `GET/POST` | `/api/blueprints` | List/upload floor plans |
| `GET/POST` | `/api/observations` | List/create observations |

### WebSocket

The dashboard connects to:

```text
ws://127.0.0.1:8000/api/ws
```

The backend can publish events including:

- `telemetry:update`
- `device:status`
- `alert:created`
- `alert:updated`
- `mission:updated`
- `observation:created`
- `camera:status`
- `vision:event`

The frontend WebSocket client reconnects with increasing delays and refreshes REST state through the dashboard data flow when needed.

---

## 13. Testing and production build

### Backend tests

Activate the backend virtual environment, then run:

```bash
cd ResQ_Rover/backend
python -m pytest tests/ -v
```

### Frontend tests

```bash
cd ResQ_Rover/frontend
npm test
```

### Frontend production build

```bash
cd ResQ_Rover/frontend
npm run build
```

The production frontend output is generated in:

```text
frontend/dist/
```

To preview the production build locally:

```bash
npm run preview
```

---

## 14. Project structure

```text
ResQ_Rover/
├── backend/
│   ├── app/
│   │   ├── api/             # FastAPI route handlers
│   │   ├── core/            # Settings, logging, errors
│   │   ├── db/              # SQLAlchemy engine and sessions
│   │   ├── models/          # ORM models
│   │   ├── schemas/         # Pydantic schemas
│   │   ├── services/        # Telemetry, device, alert, mission, etc.
│   │   ├── realtime/        # WebSocket connection manager
│   │   ├── simulator/       # Simulated telemetry generator
│   │   └── main.py          # FastAPI application and startup
│   ├── tests/               # pytest API tests
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/      # Reusable dashboard components
│   │   ├── hooks/           # Dashboard and WebSocket hooks
│   │   ├── layouts/         # Application shell
│   │   ├── pages/           # Dashboard pages
│   │   ├── services/        # REST and WebSocket clients
│   │   └── utils/           # Formatting helpers
│   └── package.json
├── docs/
│   ├── ARCHITECTURE.md
│   ├── API_DOCUMENTATION.md
│   ├── DEVELOPMENT_GUIDE.md
│   └── HARDWARE_INTEGRATION.md
├── storage/                 # Created/used at runtime; local files
├── README.md
└── ...                      # PRDs and validation documentation

# The PlatformIO firmware is a sibling directory at repository root:
../TBP_Project/
```

---

## 15. Configuration reference

Backend configuration is read from `backend/.env`. Start by copying `.env.example`.

| Variable | Default | Description |
|---|---|---|
| `HOST` | `127.0.0.1` | Backend bind host |
| `PORT` | `8000` | Backend port |
| `CORS_ORIGINS` | Local Vite origins | Allowed frontend origins |
| `DATABASE_URL` | `sqlite+pysqlite:///:memory:` | In-memory SQLite URL; current DB module uses this prototype configuration |
| `TELEMETRY_STALE_AFTER_MS` | `15000` | Device telemetry stale threshold in milliseconds |
| `CAMERA_STREAM_URL` | Empty | Camera stream URL, only when a real stream exists |
| `DEVICE_API_KEY` | Empty | Optional device API key configuration |
| `STORAGE_ROOT` | `../storage` | Local file-storage root |
| `LOG_LEVEL` | `INFO` | Backend log level |
| `HARDWARE_MODE` | `simulation` | `simulation` or `real` |

Restart the backend after changing environment settings.

---

## 16. Hardware status and limitations

The following distinctions are important when evaluating project readiness.

| Area | Current status |
|---|---|
| React dashboard | Implemented |
| FastAPI backend and REST API | Implemented |
| WebSocket event broadcasting | Implemented |
| Simulation mode | Implemented; simulated data is labeled |
| In-memory SQLite persistence | Implemented; data is lost on backend restart |
| Telemetry HTTP ingestion contract | Implemented on backend |
| Physical sensor acquisition firmware | Not implemented in supplied ESP32-CAM source |
| Sensor-to-backend transport | Requires a real hardware adapter/gateway and end-to-end test |
| ESP32-CAM still capture to microSD | Implemented in supplied firmware |
| Camera live stream / backend snapshot upload | Not implemented |
| Motor command protocol and drive control | Disabled / not implemented |
| MQ-2 calibration to ppm | Not implemented; raw ADC only |
| Computer vision | Optional design path; not required for normal backend startup |
| Production authentication | Not implemented as a complete production security system |

### Database behaviour

The backend uses an in-memory SQLite database with SQLAlchemy 2.x and `StaticPool` so requests in the same backend process share the database connection. **All database records are lost when the backend process restarts.** Local files such as uploaded floor plans may remain on disk, but their database metadata can be lost.

### Sensor interpretation

- `mq2Raw` is a raw ADC reading, not a calibrated gas concentration.
- `motionDetected` represents a PIR motion event; it does not prove that a person is present.
- Temperature, distance, and other readings should retain their source units and sensor-health context.
- Do not treat prototype alert thresholds as certified hazard measurements.

---

## 17. Safety and deployment notes

- This is a prototype and is not a certified search-and-rescue or life-safety system.
- Do not rely on simulated readings for real operational decisions.
- Clearly distinguish simulated and real sensor data.
- Verify every sensor, calibration, unit, and failure state on the actual hardware.
- Do not enable rover movement until motor control has a tested fail-safe design.
- Do not expose the development server to the public internet. Production use requires authentication, authorization, transport security, input hardening, and deployment review.
- Replace the in-memory database with an appropriately managed persistent database before relying on mission records.
- Test camera transport and image formats on the actual ESP32-CAM hardware before enabling camera functionality.

---

## 18. Further documentation

| Document | Description |
|---|---|
| `docs/ARCHITECTURE.md` | Software architecture and component responsibilities |
| `docs/API_DOCUMENTATION.md` | REST endpoints and WebSocket event reference |
| `docs/HARDWARE_INTEGRATION.md` | Telemetry schema, transport options, and hardware adapter contract |
| `docs/DEVELOPMENT_GUIDE.md` | Developer setup and workflow |
| `PRD_OVERVIEW.md` | Product requirements and scope |
| `BACKEND_PRD.md` | Backend requirements |
| `FRONTEND_PRD.md` | Frontend requirements |
| `INTEGRATION_COMMUNICATION_PRD.md` | Hardware and communication requirements |
| `STORAGE_DATABASE_PRD.md` | Storage and database requirements |
| `VISION_PRD.md` | Camera and optional computer-vision requirements |

---

**ResQ Rover — observe remotely, organize mission data, and improve situational awareness while keeping hardware capabilities and limitations explicit.**
