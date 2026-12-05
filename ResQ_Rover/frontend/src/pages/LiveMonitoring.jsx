import React, { useState, useEffect, useCallback } from 'react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, AreaChart, Area
} from 'recharts'
import {
  Ruler, Wind, Radio, Activity, RefreshCw, Power, Zap, Wifi, WifiOff,
  Gauge, AlertTriangle
} from 'lucide-react'
import { getTelemetryHistory, sendMotorCommand } from '../services/api'
import { fmt, fmtTime, fmtDateTime, timeAgo } from '../utils/format'
import DemoModeBanner from '../components/DemoModeBanner'
import LoadingSkeleton from '../components/LoadingSkeleton'

const DEFAULT_DEVICE = 'rover-01'

export default function LiveMonitoring({
  latestTelemetry,
  chartData,
  wsStatus,
  isSimulation,
  wroomData,
  wroomReceivedAt,
  wroomFreshness,
  executeMotorCommand,
}) {
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(false)
  const [deviceId, setDeviceId] = useState(DEFAULT_DEVICE)
  const [range, setRange] = useState(60)
  const [motorPending, setMotorPending] = useState(false)

  const fetchHistory = useCallback(async () => {
    setLoading(true)
    try {
      const r = await getTelemetryHistory({ deviceId, limit: range })
      setHistory((r.data || []).reverse())
    } catch {
      setHistory([])
    } finally {
      setLoading(false)
    }
  }, [deviceId, range])

  useEffect(() => {
    fetchHistory()
  }, [fetchHistory])

  // Merge live chart data with fetched history
  const displayData = chartData && chartData.length > 0
    ? chartData.filter(d => deviceId === DEFAULT_DEVICE || d.deviceId === deviceId)
    : history

  const primary = (latestTelemetry && Object.values(latestTelemetry).find(t => t.deviceId === deviceId))
    || (latestTelemetry && Object.values(latestTelemetry)[0]) || {}

  const effective = {
    device: wroomData?.device || primary.deviceId || deviceId,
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

  const freshness = wroomFreshness ? wroomFreshness() : 'offline'
  const isStale = freshness === 'stale'
  const isOffline = freshness === 'offline' || freshness === 'disconnected'
  const isConnecting = freshness === 'connecting'

  const handleMotorClick = async (cmd) => {
    setMotorPending(true)
    try {
      if (executeMotorCommand) {
        await executeMotorCommand(cmd)
      } else {
        await sendMotorCommand(cmd)
      }
    } finally {
      setMotorPending(false)
    }
  }

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-white">Live Sensor Monitoring</h1>
            {freshness === 'receiving' || freshness === 'connected' ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-950/60 border border-green-600/60 text-green-300">
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                LIVE HARDWARE STREAM
              </span>
            ) : isStale ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-yellow-950/60 border border-yellow-600/60 text-yellow-300">
                <span className="w-2 h-2 rounded-full bg-yellow-400" />
                STALE TELEMETRY
              </span>
            ) : isConnecting ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-950/60 border border-blue-600/60 text-blue-300">
                <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                CONNECTING TO HARDWARE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-950/60 border border-red-600/60 text-red-300">
                <span className="w-2 h-2 rounded-full bg-red-400" />
                HARDWARE OFFLINE
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time UDP telemetry received from ESP32-WROOM on port 4211
            {effective.receivedAt && (
              <span className="ml-2 text-slate-400">
                · Last packet {timeAgo(effective.receivedAt)}
              </span>
            )}
          </p>
        </div>

        <button
          onClick={fetchHistory}
          className="btn-secondary flex items-center gap-2 text-xs"
          title="Refresh history"
        >
          <RefreshCw size={13} />
          Refresh
        </button>
      </div>

      {isSimulation && <DemoModeBanner />}

      {/* Hardware Link Status & Motor Control */}
      <div className="card py-3 px-4 flex flex-wrap items-center justify-between gap-4 border-slate-700/60 bg-slate-900/40">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Device:</span>
            <span className="font-mono text-white font-bold">{effective.device}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Wi-Fi:</span>
            <span className={`font-semibold flex items-center gap-1 ${effective.wifiConnected ? 'text-green-400' : 'text-red-400'}`}>
              {effective.wifiConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
              {effective.wifiConnected === true ? 'Connected' : effective.wifiConnected === false ? 'Disconnected' : '—'}
            </span>
          </div>
          {effective.rssiDbm != null && (
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">RSSI:</span>
              <span className="font-mono text-slate-200">{effective.rssiDbm} dBm</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Mode:</span>
            <span className={`font-mono font-bold px-2 py-0.5 rounded text-xs ${
              effective.mode === 'AUTO'
                ? 'bg-blue-900/60 border border-blue-600/50 text-blue-300'
                : 'bg-red-900/60 border border-red-600/50 text-red-300'
            }`}>
              {effective.mode}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Motors:</span>
            <span className={`font-semibold ${effective.motorsRunning ? 'text-orange-400 font-bold' : 'text-slate-400'}`}>
              {effective.motorsRunning === true ? '● RUNNING' : effective.motorsRunning === false ? '○ STOPPED' : '—'}
            </span>
          </div>
        </div>

        {/* Quick motor triggers */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => handleMotorClick('STOP')}
            disabled={motorPending}
            className={`px-3 py-1.5 rounded text-xs font-bold transition-all flex items-center gap-1.5 ${
              effective.mode === 'STOP'
                ? 'bg-red-600 text-white shadow-lg shadow-red-900/30'
                : 'bg-red-950/80 text-red-400 border border-red-700/60 hover:bg-red-900/80'
            }`}
          >
            <Power size={13} />
            STOP
          </button>
          <button
            onClick={() => handleMotorClick('AUTO')}
            disabled={motorPending}
            className={`px-3 py-1.5 rounded text-xs font-bold transition-all flex items-center gap-1.5 ${
              effective.mode === 'AUTO'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/30'
                : 'bg-blue-950/80 text-blue-400 border border-blue-700/60 hover:bg-blue-900/80'
            }`}
          >
            <Zap size={13} />
            AUTO
          </button>
        </div>
      </div>

      {/* Sensor Metric Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        {/* Distance */}
        <div className={`card border-cyan-700/40 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-cyan-400">
            <Ruler size={15} />
            <p className="metric-label text-slate-400">Distance</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className="metric-value text-cyan-300">
              {effective.distanceCm != null ? fmt(effective.distanceCm, 1) : '—'}
            </span>
            <span className="metric-unit">cm</span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">Ultrasonic nearest distance</p>
        </div>

        {/* Gas / Smoke MQ-2 */}
        <div className={`card border-purple-700/40 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-purple-400">
            <Wind size={15} />
            <p className="metric-label text-slate-400">Gas / Smoke (MQ-2)</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className="metric-value text-purple-300">
              {effective.gasRaw != null ? fmt(effective.gasRaw, 0) : '—'}
            </span>
            <span className="metric-unit">raw ADC</span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">Relative gas indicator</p>
        </div>

        {/* Gas Voltage */}
        <div className={`card border-purple-700/30 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-purple-300">
            <Zap size={15} />
            <p className="metric-label text-slate-400">Gas Analog Voltage</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className="metric-value text-purple-200">
              {effective.gasVoltage != null ? fmt(effective.gasVoltage, 3) : '—'}
            </span>
            <span className="metric-unit">V</span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">MQ-2 analog voltage</p>
        </div>

        {/* PIR Motion */}
        <div className={`card flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''} ${effective.pirMotion ? 'border-yellow-700/50' : 'border-green-700/40'}`}>
          <div className="flex items-center gap-1.5 text-green-400">
            <Radio size={15} />
            <p className="metric-label text-slate-400">PIR Motion</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className={`metric-value ${effective.pirMotion ? 'text-yellow-300' : 'text-green-300'}`}>
              {effective.pirMotion == null ? '—' : effective.pirMotion ? 'Triggered' : 'Clear'}
            </span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">PIR event indicator</p>
        </div>

        {/* Motor state */}
        <div className={`card border-orange-700/30 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-orange-400">
            <Gauge size={15} />
            <p className="metric-label text-slate-400">Motors</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className={`metric-value ${effective.motorsRunning ? 'text-orange-300' : 'text-slate-400'}`}>
              {effective.motorsRunning == null ? '—' : effective.motorsRunning ? 'Running' : 'Stopped'}
            </span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">Mode: {effective.mode}</p>
        </div>

        {/* Signal RSSI */}
        <div className={`card border-teal-700/30 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-teal-400">
            <Wifi size={15} />
            <p className="metric-label text-slate-400">Wi-Fi RSSI</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className="metric-value text-teal-300">
              {effective.rssiDbm != null ? fmt(effective.rssiDbm, 1) : '—'}
            </span>
            <span className="metric-unit">dBm</span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">ESP32 link signal</p>
        </div>

        {/* Rolling Readings Counter */}
        <div className={`card border-slate-700/40 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-slate-400">
            <Activity size={15} />
            <p className="metric-label text-slate-400">Readings Counter</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className="metric-value text-slate-200">
              {effective.sensorReadings != null ? effective.sensorReadings : '—'}
            </span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">Firmware sequence count</p>
        </div>

        {/* Ambient Temperature (if present) */}
        <div className={`card border-slate-700/40 flex flex-col gap-1 ${isOffline ? 'opacity-50' : ''}`}>
          <div className="flex items-center gap-1.5 text-orange-400">
            <Activity size={15} />
            <p className="metric-label text-slate-400">Temperature</p>
          </div>
          <div className="flex items-baseline gap-1.5 my-1">
            <span className="metric-value text-orange-300">
              {primary.temperatureC != null ? fmt(primary.temperatureC, 1) : '—'}
            </span>
            <span className="metric-unit">°C</span>
          </div>
          <p className="text-xs text-slate-500 italic mt-auto">Onboard thermal sensor</p>
        </div>
      </div>

      {/* Chart controls */}
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-400">History points:</span>
        {[30, 60, 100, 200].map(n => (
          <button
            key={n}
            onClick={() => setRange(n)}
            className={`text-xs px-3 py-1 rounded border transition-colors
              ${range === n ? 'bg-orange-600 border-orange-500 text-white' : 'border-slate-600 text-slate-400 hover:border-slate-400 hover:text-slate-200'}`}
          >
            {n}
          </button>
        ))}
        <button onClick={fetchHistory} className="btn-secondary text-xs ml-auto">Refresh</button>
      </div>

      {/* Distance chart */}
      <div className="card">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
            <Ruler size={14} className="text-cyan-400" />
            Ultrasonic Distance History (cm)
          </h2>
          <span className="text-xs text-slate-500 font-mono">Real hardware telemetry</span>
        </div>
        {loading ? (
          <div className="h-40 animate-pulse bg-slate-800 rounded" />
        ) : displayData && displayData.filter(d => d.distanceCm != null).length > 1 ? (
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={displayData.filter(d => d.distanceCm != null)} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
              <XAxis dataKey="receivedAt" tickFormatter={v => fmtTime(v)} tick={{ fill: '#64748b', fontSize: 10 }} />
              <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: '#1a1d27', border: '1px solid #2a2d3a', borderRadius: 8 }}
                labelFormatter={v => fmtDateTime(v)}
                formatter={(v) => [fmt(v, 1, 'cm'), 'Distance']}
              />
              <Line type="monotone" dataKey="distanceCm" stroke="#22d3ee" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-40 flex items-center justify-center text-slate-600 text-xs italic">
            {isOffline ? 'No distance telemetry — device offline' : 'Waiting for incoming distance telemetry…'}
          </div>
        )}
      </div>

      {/* Gas chart */}
      <div className="card">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
            <Wind size={14} className="text-purple-400" />
            MQ-2 Gas / Smoke Sensor — Raw ADC
          </h2>
          <span className="text-xs text-slate-500 font-mono">Real hardware telemetry</span>
        </div>
        <p className="text-xs text-slate-500 mb-3 italic">
          Raw analog-to-digital converter reading. Higher values indicate more gas/smoke relative to baseline.
        </p>
        {loading ? (
          <div className="h-40 animate-pulse bg-slate-800 rounded" />
        ) : displayData && displayData.filter(d => d.mq2Raw != null).length > 1 ? (
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={displayData.filter(d => d.mq2Raw != null)} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
              <defs>
                <linearGradient id="mq2GradLive" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#a855f7" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#2a2d3a" />
              <XAxis dataKey="receivedAt" tickFormatter={v => fmtTime(v)} tick={{ fill: '#64748b', fontSize: 10 }} />
              <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: '#1a1d27', border: '1px solid #2a2d3a', borderRadius: 8 }}
                labelFormatter={v => fmtDateTime(v)}
                formatter={(v) => [v !== null && v !== undefined ? `${v} (raw ADC)` : '—', 'MQ-2']}
              />
              <Area type="monotone" dataKey="mq2Raw" stroke="#a855f7" fill="url(#mq2GradLive)" dot={false} strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-40 flex items-center justify-center text-slate-600 text-xs italic">
            {isOffline ? 'No gas telemetry — device offline' : 'Waiting for incoming gas telemetry…'}
          </div>
        )}
      </div>
    </div>
  )
}
