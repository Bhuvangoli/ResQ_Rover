# ResQ Rover — Operations Dashboard

A remotely operated reconnaissance rover dashboard for preliminary situational awareness
in hazardous or inaccessible environments.

> **Prototype Notice**: This software uses an in-memory SQLite database.
> All mission data is lost when the backend restarts. This is by design for the prototype.

## Features

- **Live telemetry dashboard** — temperature, gas/smoke (MQ-2 raw ADC), distance, PIR motion, battery
- **Real-time WebSocket updates** — sensor readings update live without page refresh
- **Alert engine** — configurable threshold rules with severity levels (info/warning/critical)
- **Mission management** — create, start, stop missions; export telemetry as CSV/JSON
- **Building map** — upload PNG/JPEG floor plans, place manual observation markers
- **Hardware simulator** — full demonstration mode with labeled simulated data (no rover required)
- **Camera panel** — displays stream status; ready for MJPEG integration
- **Hardware abstraction** — same code path for simulated and real rover data

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React 18 + Vite 5 |
| Styling | Tailwind CSS 3 |
| Charts | Recharts |
| Backend | Python 3 + FastAPI |
| ORM | SQLAlchemy 2.x |
| Database | In-memory SQLite |
| Real-time | FastAPI WebSockets (native browser WebSocket API) |
| Visualization | SVG (building map markers) |

## Prerequisites

- Python 3.10 or later
- Node.js 18 or later and npm

## Quick Start

### 1. Backend

```bash
cd ResQ_Rover/backend

# Create and activate virtual environment
python3 -m venv .venv
# Windows:
.venv\Scripts\Activate.ps1
# macOS/Linux:
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Copy and configure environment
cp .env.example .env

# Start server (simulation mode by default)
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Backend available at: `http://127.0.0.1:8000`
API docs: `http://127.0.0.1:8000/docs`

### 2. Frontend

```bash
cd ResQ_Rover/frontend

npm install
npm run dev
```

Dashboard available at: `http://localhost:5173`

## Simulator Configuration

The hardware simulator runs by default:

```env
HARDWARE_MODE=simulation
```

All simulated readings are clearly labeled **SIMULATED** in the UI and in API responses (`sourceMode: "simulated"`).

To disable the simulator when connecting real hardware:

```env
HARDWARE_MODE=real
```

## Testing

### Backend

```bash
cd ResQ_Rover/backend
.venv\Scripts\python.exe -m pytest tests/ -v
```

### Frontend Production Build

```bash
cd ResQ_Rover/frontend
npm run build
```

## API Documentation

- Interactive Swagger UI: `http://127.0.0.1:8000/docs`
- OpenAPI JSON: `http://127.0.0.1:8000/openapi.json`
- Markdown reference: `docs/API_DOCUMENTATION.md`

## Hardware Integration

The physical rover hardware is under separate development.
See `docs/HARDWARE_INTEGRATION.md` for:
- Telemetry data contract (JSON schema, field specs, units)
- Transport options (HTTP POST or USB serial)
- Command protocol (disabled until hardware is verified)
- Camera integration plan
- How to implement the real hardware adapter

## Documentation

| Document | Location |
|---|---|
| Architecture | `docs/ARCHITECTURE.md` |
| API Reference | `docs/API_DOCUMENTATION.md` |
| Hardware Integration | `docs/HARDWARE_INTEGRATION.md` |
| Development Guide | `docs/DEVELOPMENT_GUIDE.md` |

## Important Limitations

- **Ephemeral database**: All missions, telemetry, alerts and device records are lost on backend restart.
- **Camera**: Current ESP32-CAM firmware does not expose a stream — camera panel shows placeholder.
- **Motor commands**: Disabled in this release; requires hardware verification before enabling.
- **MQ-2 readings**: Displayed as raw ADC values; not calibrated to ppm.
- **Hazard assessment**: Alert thresholds are configurable prototypes, not certified safety ratings.
- **No production-grade auth**: Suitable for local LAN only; add authentication before exposing to network.

## Project Layout

```
ResQ_Rover/
├── backend/           Python FastAPI backend
│   ├── app/           Application modules
│   ├── tests/         pytest suite
│   └── requirements.txt
├── frontend/          React + Vite dashboard
│   └── src/
├── storage/           Local file storage (created at runtime)
├── vision/            Optional OpenCV module
├── docs/              Documentation
└── README.md
```
