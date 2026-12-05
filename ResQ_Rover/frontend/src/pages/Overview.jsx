import React, { useState } from 'react'
import {
  Ruler, Wind, Radio, Activity, RefreshCw, AlertTriangle,
  Wifi, WifiOff, Power, Gauge, Zap, Video, CheckCircle2,
  Clock, Server, Eye, ShieldAlert, Cpu
} from 'lucide-react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, AreaChart, Area
} from 'recharts'
import SensorMetricCard from '../components/SensorMetricCard'
import AlertList from '../components/AlertList'
import DemoModeBanner from '../components/DemoModeBanner'
import LoadingSkeleton from '../components/LoadingSkeleton'
import ErrorState from '../components/ErrorState'
import { fmt, fmtTime, fmtDateTime, timeAgo, statusDotColor, statusColor } from '../utils/format'

function MissionBanner({ mission }) {
  if (!mission) {
    return (
      <div className="card border-dashed border-slate-600 flex items-center gap-3 text-slate-500">
        <Activity size={16} />
        <span className="text-sm">No active mission. Create one on the Missions page.</span>
      </div>
    )
  }

  return (
    <div className="card border-green-700/50 bg-green-950/20 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="status-dot bg-green-400 animate-pulse" />
        <div>
          <span className="text-sm font-semibold text-green-300">ACTIVE MISSION</span>
          <span className="text-sm text-slate-300 ml-2">{mission.name}</span>
        </div>
      </div>
      {mission.startedAt && (
        <span className="text-xs text-slate-500">Started {timeAgo(mission.startedAt)}</span>
      )}
    </div>
  )
}

function DiagnosticsSection({ diagnostics, wsStatus }) {
  const backendConnected = wsStatus === 'connected'
  const wroom = diagnostics?.wroom || {}
  const camera = diagnostics?.camera || {}

  // Badges & styling helpers
  const getStatusBadge = (status) => {
    const s = (status || '').toLowerCase()
    if (s === 'receiving' || s === 'connected' || s === 'live') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-950/60 border border-green-600/50 text-green-300">
          <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
          Receiving
        </span>
      )
    }
    if (s === 'stale') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-yellow-950/60 border border-yellow-600/50 text-yellow-300">
          <span className="w-1.5 h-1.5 rounded-full bg-yellow-400" />
          Stale
        </span>
      )
    }
    if (s === 'connecting') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-950/60 border border-blue-600/50 text-blue-300">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
          Connecting
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-950/60 border border-red-600/50 text-red-300">
        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
        Offline
      </span>
    )
  }

  return (
    <div className="card space-y-3 border-slate-700/60">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <Cpu size={16} className="text-orange-400" />
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">
            Live Hardware Diagnostics
          </h2>
        </div>
        <span className="text-xs text-slate-500 font-mono">
          Measured UDP telemetry & video stream pipeline
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2 pr-4 font-semibold">Diagnostic Subsystem</th>
              <th className="py-2 pr-4 font-semibold">Link State</th>
              <th className="py-2 pr-4 font-semibold">Last Packet / Frame</th>
              <th className="py-2 pr-4 font-semibold">Age</th>
              <th className="py-2 font-semibold">Measured Throughput</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 font-mono text-slate-300">
            {/* Backend API */}
            <tr>
              <td className="py-2.5 pr-4 font-sans font-medium text-slate-200 flex items-center gap-1.5">
                <Server size={14} className="text-blue-400" />
                Backend API (HTTP / WS)
              </td>
              <td className="py-2.5 pr-4">
                {backendConnected ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-950/60 border border-green-600/50 text-green-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                    Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-950/60 border border-red-600/50 text-red-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                    Disconnected
                  </span>
                )}
              </td>
              <td className="py-2.5 pr-4 text-slate-400">WebSocket Active</td>
              <td className="py-2.5 pr-4 text-slate-400">—</td>
              <td className="py-2.5 text-slate-300">FastAPI Port 8000</td>
            </tr>

            {/* WROOM UDP */}
            <tr>
              <td className="py-2.5 pr-4 font-sans font-medium text-slate-200 flex items-center gap-1.5">
                <Activity size={14} className="text-green-400" />
                WROOM UDP Telemetry (Port 4211)
              </td>
              <td className="py-2.5 pr-4">
                {getStatusBadge(wroom.status)}
              </td>
              <td className="py-2.5 pr-4">
                {wroom.lastPacketIso ? fmtTime(wroom.lastPacketIso) : 'None received'}
              </td>
              <td className="py-2.5 pr-4">
                {wroom.lastPacketAgeSeconds != null
                  ? `${wroom.lastPacketAgeSeconds.toFixed(1)}s ago`
                  : '—'}
              </td>
              <td className="py-2.5 text-cyan-300 font-bold">
                {wroom.packetRate != null ? `${wroom.packetRate.toFixed(1)} pkts/s` : '0.0 pkts/s'}
                <span className="text-slate-500 font-normal ml-2">
                  ({wroom.packetsReceived || 0} total)
                </span>
              </td>
            </tr>

            {/* CAM UDP */}
            <tr>
              <td className="py-2.5 pr-4 font-sans font-medium text-slate-200 flex items-center gap-1.5">
                <Video size={14} className="text-purple-400" />
                CAM UDP Stream (Port 4210)
              </td>
              <td className="py-2.5 pr-4">
                {getStatusBadge(camera.status)}
              </td>
              <td className="py-2.5 pr-4">
                {camera.lastFrameIso ? fmtTime(camera.lastFrameIso) : 'None received'}
              </td>
              <td className="py-2.5 pr-4">
                {camera.lastFrameAgeSeconds != null
                  ? `${camera.lastFrameAgeSeconds.toFixed(1)}s ago`
                  : '—'}
              </td>
              <td className="py-2.5 text-purple-300 font-bold">
                {camera.frameRate != null ? `${camera.frameRate.toFixed(1)} fps` : '0.0 fps'}
                <span className="text-slate-500 font-normal ml-2">
                  ({camera.totalFrames || 0} frames)
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function SimpleSparkline({ data, dataKey, color }) {
  if (!data || data.length < 2) return null
  const sliced = data.slice(-20).map(d => ({
    t: fmtTime(d.time || d.receivedAt),
    v: d[dataKey],
  })).filter(d => d.v !== null && d.v !== undefined)

  if (sliced.length < 2) return null

  return (
    <ResponsiveContainer width="100%" height={40}>
      <LineChart data={sliced} margin={{ top: 2, right: 2, left: 2, bottom: 2 }}>
        <Line type="monotone" dataKey="v" stroke={color} dot={false} strokeWidth={1.5} />
      </LineChart>
    </ResponsiveContainer>
  )
}

export default function Overview({
  loading,
  error,
  dashboard,
  devices,
  latestTelemetry,
  chartData,
  alerts,
  activeMission,
  lastUpdated,
  wsStatus,
  refresh,
  onAlertsChanged,
  wroomData,
  wroomReceivedAt,
  wroomConnectionState,
  diagnostics,
  executeMotorCommand,
}) {
  const [motorPending, setMotorPending] = useState(false)

  if (loading) return <LoadingSkeleton rows={8} />
  if (error) return <ErrorState message={error} onRetry={refresh} />

  const isSimulation = dashboard?.hardwareMode === 'simulation'
  const primary = (latestTelemetry && Object.values(latestTelemetry)[0]) || {}

  // Effective hardware telemetry: WROOM data takes absolute precedence
  const effectiveData = {
    device: wroomData?.device || primary.deviceId || 'rover-01',
    distanceCm: wroomData?.distanceCm ?? primary.distanceCm,
    gasRaw: wroomData?.gasRaw ?? primary.mq2Raw,
    gasVoltage: wroomData?.gasVoltage ?? primary.gasVoltage,
    pirMotion: wroomData?.pirMotion ?? primary.motionDetected,
    motorsRunning: wroomData?.motorsRunning ?? primary.motorsRunning,
    mode: wroomData?.mode || primary.mode || 'STOP',
    wifiConnected: wroomData?.wifiConnected ?? primary.wifiConnected,
    rssiDbm: wroomData?.rssiDbm ?? primary.rssiDbm,
    sensorReadings: wroomData?.sensorReadings ?? primary.sensorReadings,
    receivedAt: wroomReceivedAt ? new Date(wroomReceivedAt).toISOString() : primary.receivedAt,
    sourceMode: primary.sourceMode || 'real',
  }

  const connectionState = wroomConnectionState || 'connecting'
  const isStale = connectionState === 'stale'
  const isOffline = connectionState === 'disconnected'

  const activeAlerts = alerts?.filter(a => a.status === 'active') || []

  const handleMotorClick = async (cmd) => {
    setMotorPending(true)
    try {
      if (executeMotorCommand) {
        await executeMotorCommand(cmd)
      }
    } finally {
      setMotorPending(false)
    }
  }

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-white">Operations Overview</h1>
            {/* Real Hardware Connection Badge */}
            {connectionState === 'connected' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-950/60 border border-green-600/60 text-green-300">
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                ROVER ONLINE
              </span>
            )}
            {connectionState === 'stale' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-yellow-950/60 border border-yellow-600/60 text-yellow-300">
                <span className="w-2 h-2 rounded-full bg-yellow-400" />
                TELEMETRY STALE
              </span>
            )}
            {connectionState === 'connecting' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-950/60 border border-blue-600/60 text-blue-300">
                <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                WAITING FOR ROVER
              </span>
            )}
            {connectionState === 'disconnected' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-950/60 border border-red-600/60 text-red-300">
                <span className="w-2 h-2 rounded-full bg-red-400" />
                ROVER OFFLINE
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {lastUpdated ? `Last updated: ${lastUpdated.toLocaleTimeString()}` : 'Connecting…'}
            {effectiveData.receivedAt && (
              <span className="ml-2 text-slate-400">
                · Hardware packet: {timeAgo(effectiveData.receivedAt)}
              </span>
            )}
          </p>
        </div>
        <button
          onClick={refresh}
          className="btn-secondary flex items-center gap-2 text-sm"
          title="Refresh dashboard"
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {isSimulation && <DemoModeBanner />}

      {/* ── Section 8: Live Data Diagnostics Section ────────────────── */}
      <DiagnosticsSection diagnostics={diagnostics} wsStatus={wsStatus} />

      {/* ── Motor Control & Hardware Bar ────────────────────────────── */}
      <div className="card py-3 px-4 flex flex-wrap items-center justify-between gap-4 border-slate-700/60 bg-slate-900/40">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Device:</span>
            <span className="font-mono text-white font-bold">{effectiveData.device}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Wi-Fi:</span>
            <span className={`font-semibold flex items-center gap-1 ${effectiveData.wifiConnected ? 'text-green-400' : 'text-red-400'}`}>
              {effectiveData.wifiConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
              {effectiveData.wifiConnected === true ? 'Connected' : effectiveData.wifiConnected === false ? 'Disconnected' : '—'}
            </span>
          </div>

          {effectiveData.rssiDbm != null && (
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Signal:</span>
              <span className="font-mono text-slate-200">{effectiveData.rssiDbm} dBm</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Drive Mode:</span>
            <span className={`font-mono font-bold px-2 py-0.5 rounded text-xs ${
              effectiveData.mode === 'AUTO'
                ? 'bg-blue-900/60 border border-blue-600/50 text-blue-300'
                : 'bg-red-900/60 border border-red-600/50 text-red-300'
            }`}>
              {effectiveData.mode}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Motors:</span>
            <span className={`font-semibold ${effectiveData.motorsRunning ? 'text-orange-400 font-bold' : 'text-slate-400'}`}>
              {effectiveData.motorsRunning === true ? '● RUNNING' : effectiveData.motorsRunning === false ? '○ STOPPED' : '—'}
            </span>
          </div>
        </div>

        {/* Motor Command Buttons */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 font-medium mr-1">Motor Control:</span>
          <button
            onClick={() => handleMotorClick('STOP')}
            disabled={motorPending}
            className={`px-3 py-1.5 rounded text-xs font-bold transition-all flex items-center gap-1.5 ${
              effectiveData.mode === 'STOP'
                ? 'bg-red-600 text-white shadow-lg shadow-red-900/30 ring-1 ring-red-400'
                : 'bg-red-950/80 text-red-400 border border-red-700/60 hover:bg-red-900/80'
            }`}
          >
            <Power size={13} />
            EMERGENCY STOP
          </button>
          <button
            onClick={() => handleMotorClick('AUTO')}
            disabled={motorPending}
            className={`px-3 py-1.5 rounded text-xs font-bold transition-all flex items-center gap-1.5 ${
              effectiveData.mode === 'AUTO'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/30 ring-1 ring-blue-400'
                : 'bg-blue-950/80 text-blue-400 border border-blue-700/60 hover:bg-blue-900/80'
            }`}
          >
            <Zap size={13} />
            AUTO DRIVE
          </button>
        </div>
      </div>

      {/* Mission banner */}
      <MissionBanner mission={activeMission} />

      {/* Sensor cards */}
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
          Live Sensor Readings (ESP32-WROOM Hardware)
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {/* Distance */}
          <SensorMetricCard
            icon={<Ruler size={16} className="text-cyan-400" />}
            label="Distance"
            value={effectiveData.distanceCm != null ? fmt(effectiveData.distanceCm, 1) : '—'}
            unit="cm"
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color="text-cyan-300"
            note="Ultrasonic nearest distance"
          >
            <SimpleSparkline data={chartData} dataKey="distanceCm" color="#22d3ee" />
          </SensorMetricCard>

          {/* Gas / Smoke MQ-2 */}
          <SensorMetricCard
            icon={<Wind size={16} className="text-purple-400" />}
            label="Gas/Smoke (MQ-2)"
            value={effectiveData.gasRaw != null ? fmt(effectiveData.gasRaw, 0) : '—'}
            unit="raw ADC"
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color="text-purple-300"
            note={effectiveData.gasVoltage != null ? `Voltage: ${fmt(effectiveData.gasVoltage, 3)} V` : 'Raw ADC reading'}
          >
            <SimpleSparkline data={chartData} dataKey="mq2Raw" color="#a855f7" />
          </SensorMetricCard>

          {/* Gas Voltage */}
          <SensorMetricCard
            icon={<Zap size={16} className="text-purple-300" />}
            label="Gas Analog Voltage"
            value={effectiveData.gasVoltage != null ? fmt(effectiveData.gasVoltage, 3) : '—'}
            unit="V"
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color="text-purple-200"
            note="MQ-2 analog pin output"
          />

          {/* PIR Motion */}
          <SensorMetricCard
            icon={<Radio size={16} className="text-green-400" />}
            label="PIR Motion"
            value={effectiveData.pirMotion == null ? '—' : effectiveData.pirMotion ? 'Triggered' : 'Clear'}
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color={effectiveData.pirMotion ? 'text-yellow-300' : 'text-green-300'}
            note="PIR motion event indicator"
          />

          {/* Motors */}
          <SensorMetricCard
            icon={<Gauge size={16} className="text-orange-400" />}
            label="Motor State"
            value={effectiveData.motorsRunning == null ? '—' : effectiveData.motorsRunning ? 'Running' : 'Stopped'}
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color={effectiveData.motorsRunning ? 'text-orange-300' : 'text-slate-400'}
            note={`Mode: ${effectiveData.mode}`}
          />

          {/* Wi-Fi & RSSI */}
          <SensorMetricCard
            icon={<Wifi size={16} className="text-teal-400" />}
            label="Signal (RSSI)"
            value={effectiveData.rssiDbm != null ? fmt(effectiveData.rssiDbm, 1) : '—'}
            unit="dBm"
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color="text-teal-300"
            note={effectiveData.wifiConnected ? 'Wi-Fi Connected' : 'Wi-Fi Disconnected'}
          />

          {/* Rolling readings counter */}
          <SensorMetricCard
            icon={<Activity size={16} className="text-slate-400" />}
            label="Sensor Readings"
            value={effectiveData.sensorReadings != null ? effectiveData.sensorReadings : '—'}
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color="text-slate-200"
            note="Rolling firmware packet counter"
          />

          {/* Temperature (if present) */}
          <SensorMetricCard
            icon={<Activity size={16} className="text-orange-400" />}
            label="Temperature"
            value={primary.temperatureC != null ? fmt(primary.temperatureC, 1) : '—'}
            unit="°C"
            timestamp={effectiveData.receivedAt}
            sourceMode={effectiveData.sourceMode}
            isStale={isStale || isOffline}
            color="text-orange-300"
            note="Onboard thermal sensor"
          />
        </div>
      </div>

      {/* ── Real Hardware Charts ────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Distance Chart */}
        <div className="card">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
              <Ruler size={14} className="text-cyan-400" />
              Ultrasonic Distance History (cm)
            </h2>
            <span className="text-xs text-slate-500 font-mono">Live hardware data</span>
          </div>
          {chartData && chartData.filter(d => d.distanceCm != null).length > 1 ? (
            <ResponsiveContainer width="100%" height={170}>
              <LineChart data={chartData.filter(d => d.distanceCm != null).slice(-30)} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
                <XAxis
                  dataKey="receivedAt"
                  tickFormatter={v => fmtTime(v)}
                  tick={{ fill: '#64748b', fontSize: 10 }}
                />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} domain={['auto', 'auto']} />
                <Tooltip
                  contentStyle={{ background: '#1a1d27', border: '1px solid #2a2d3a', borderRadius: 8 }}
                  labelFormatter={v => fmtDateTime(v)}
                  formatter={(v) => [fmt(v, 1, 'cm'), 'Distance']}
                />
                <Line type="monotone" dataKey="distanceCm" stroke="#22d3ee" dot={false} strokeWidth={2} name="Distance (cm)" />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-40 flex items-center justify-center text-slate-600 text-xs italic">
              {isOffline ? 'No live distance data (hardware offline)' : 'Waiting for incoming distance telemetry…'}
            </div>
          )}
        </div>

        {/* Gas / Smoke Chart */}
        <div className="card">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
              <Wind size={14} className="text-purple-400" />
              MQ-2 Gas / Smoke History (raw ADC)
            </h2>
            <span className="text-xs text-slate-500 font-mono">Live hardware data</span>
          </div>
          {chartData && chartData.filter(d => d.mq2Raw != null).length > 1 ? (
            <ResponsiveContainer width="100%" height={170}>
              <AreaChart data={chartData.filter(d => d.mq2Raw != null).slice(-30)} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                <defs>
                  <linearGradient id="gasGradOverview" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a855f7" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
                <XAxis
                  dataKey="receivedAt"
                  tickFormatter={v => fmtTime(v)}
                  tick={{ fill: '#64748b', fontSize: 10 }}
                />
                <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip
                  contentStyle={{ background: '#1a1d27', border: '1px solid #2a2d3a', borderRadius: 8 }}
                  labelFormatter={v => fmtDateTime(v)}
                  formatter={(v) => [v != null ? `${v} (raw ADC)` : '—', 'MQ-2 Gas']}
                />
                <Area type="monotone" dataKey="mq2Raw" stroke="#a855f7" fill="url(#gasGradOverview)" dot={false} strokeWidth={2} name="MQ-2 Gas" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-40 flex items-center justify-center text-slate-600 text-xs italic">
              {isOffline ? 'No live gas data (hardware offline)' : 'Waiting for incoming gas telemetry…'}
            </div>
          )}
        </div>
      </div>

      {/* Alerts */}
      <div className="card">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
            <AlertTriangle size={14} className={activeAlerts.length > 0 ? 'text-yellow-400' : 'text-slate-500'} />
            Active Alerts
            {activeAlerts.length > 0 && (
              <span className="bg-red-600 text-white text-xs font-bold px-1.5 py-0.5 rounded-full">
                {activeAlerts.length}
              </span>
            )}
          </h2>
        </div>
        <AlertList alerts={alerts} onAcknowledged={onAlertsChanged} />
      </div>
    </div>
  )
}
