/**
 * Central dashboard state hook.
 * Fetches initial data from REST and updates via WebSocket events.
 * Bounded chart history (last 60 real readings per device).
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  getDashboard,
  getAlerts,
  getTelemetryHistory,
  getDevices,
  getDiagnostics,
  sendMotorCommand,
} from '../services/api'
import { useWebSocket } from './useWebSocket'

const CHART_MAX_POINTS = 60

// Thresholds matching backend
const WROOM_LIVE_MS  = 3000   // Packet within 3s = receiving/connected
const WROOM_STALE_MS = 10000  // Packet within 10s = stale; >10s = offline
const CAM_LIVE_MS    = 3000
const CAM_STALE_MS   = 8000

/** Derive connection state: 'connected' | 'stale' | 'disconnected' | 'connecting' */
export function deriveDeviceState(receivedAtMs, hasHadData = false) {
  if (!receivedAtMs) {
    return hasHadData ? 'disconnected' : 'connecting'
  }
  const age = Date.now() - receivedAtMs
  if (age <= WROOM_LIVE_MS) return 'connected'
  if (age <= WROOM_STALE_MS) return 'stale'
  return 'disconnected'
}

export function useDashboard() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [devices, setDevices] = useState([])
  const [latestTelemetry, setLatestTelemetry] = useState({}) // keyed by deviceId
  const [chartData, setChartData] = useState([]) // flat list for charts
  const [alerts, setAlerts] = useState([])
  const [activeMission, setActiveMission] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)

  // Diagnostics & Hardware state
  const [diagnostics, setDiagnostics] = useState(null)
  const [wroomData, setWroomData] = useState(null)
  const [wroomReceivedAt, setWroomReceivedAt] = useState(null)
  const [hadWroomData, setHadWroomData] = useState(false)

  const refreshRef = useRef(null)
  const diagIntervalRef = useRef(null)

  const fetchDiagnostics = useCallback(async () => {
    try {
      const resp = await getDiagnostics()
      if (resp && resp.data) {
        setDiagnostics(resp.data)
        if (resp.data.wroom?.lastPacketTimestamp) {
          const tsMs = resp.data.wroom.lastPacketTimestamp * 1000
          setWroomReceivedAt(tsMs)
          setHadWroomData(true)
        }
      }
    } catch {
      // Backend may be temporarily unreachable
    }
  }, [])

  const fetchInitial = useCallback(async () => {
    try {
      setError(null)
      const [dash, alertsResp, histResp, devsResp, diagResp] = await Promise.all([
        getDashboard(),
        getAlerts(),
        getTelemetryHistory({ limit: 60 }),
        getDevices(),
        getDiagnostics().catch(() => ({ data: null })),
      ])

      const data = dash.data
      setDashboard(data)
      setActiveMission(data.activeMission)
      setDevices(devsResp.data || [])

      // Seed latest telemetry keyed by deviceId
      const latestMap = {}
      for (const t of data.latestTelemetry || []) {
        latestMap[t.deviceId] = t
      }
      setLatestTelemetry(latestMap)

      // Seed initial wroomData if latestTelemetry has hardware fields
      const firstTelem = data.latestTelemetry && data.latestTelemetry[0]
      if (firstTelem) {
        setWroomData({
          device: firstTelem.deviceId,
          distanceCm: firstTelem.distanceCm,
          gasRaw: firstTelem.mq2Raw,
          gasVoltage: firstTelem.gasVoltage,
          pirMotion: firstTelem.motionDetected,
          motorsRunning: firstTelem.motorsRunning,
          mode: firstTelem.mode,
          wifiConnected: firstTelem.wifiConnected,
          rssiDbm: firstTelem.rssiDbm,
          sensorReadings: firstTelem.sensorReadings,
        })
        if (firstTelem.receivedAt) {
          setWroomReceivedAt(new Date(firstTelem.receivedAt).getTime())
          setHadWroomData(true)
        }
      }

      // Seed chart data from history (oldest first for charts)
      const history = (histResp.data || []).reverse()
      setChartData(history.slice(-CHART_MAX_POINTS))

      setAlerts(alertsResp.data || [])
      if (diagResp.data) {
        setDiagnostics(diagResp.data)
      }
      setLastUpdated(new Date())
    } catch (err) {
      setError(err.message || 'Failed to load dashboard data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchInitial()

    // Refresh diagnostics every 2 seconds for live rate & timestamps
    diagIntervalRef.current = setInterval(fetchDiagnostics, 2000)

    // Full refresh every 30s as safety check
    refreshRef.current = setInterval(fetchInitial, 30000)

    return () => {
      if (diagIntervalRef.current) clearInterval(diagIntervalRef.current)
      if (refreshRef.current) clearInterval(refreshRef.current)
    }
  }, [fetchInitial, fetchDiagnostics])

  const handleWsEvent = useCallback((envelope) => {
    const { event, data } = envelope
    const nowMs = Date.now()

    if (event === 'telemetry:update') {
      setLatestTelemetry(prev => ({ ...prev, [data.deviceId]: data }))
      setWroomReceivedAt(nowMs)
      setHadWroomData(true)

      setWroomData(prev => ({
        ...prev,
        device: data.deviceId,
        distanceCm: data.distanceCm,
        gasRaw: data.mq2Raw,
        gasVoltage: data.gasVoltage ?? prev?.gasVoltage,
        pirMotion: data.motionDetected,
        motorsRunning: data.motorsRunning ?? prev?.motorsRunning,
        mode: data.mode ?? prev?.mode,
        wifiConnected: data.wifiConnected ?? prev?.wifiConnected,
        rssiDbm: data.rssiDbm ?? prev?.rssiDbm,
        sensorReadings: data.sensorReadings ?? prev?.sensorReadings,
      }))

      setChartData(prev => {
        const next = [...prev, { ...data, time: data.receivedAt || new Date().toISOString() }]
        return next.slice(-CHART_MAX_POINTS)
      })
      setLastUpdated(new Date())
    }

    if (event === 'wroom:update') {
      setWroomData(data)
      setWroomReceivedAt(nowMs)
      setHadWroomData(true)

      // Also append to chart data if valid readings are present
      if (data.distanceCm != null || data.gasRaw != null) {
        const point = {
          deviceId: data.device || 'rover-01',
          receivedAt: new Date().toISOString(),
          distanceCm: data.distanceCm,
          mq2Raw: data.gasRaw,
          gasVoltage: data.gasVoltage,
          motionDetected: data.pirMotion,
          rssiDbm: data.rssiDbm,
          sourceMode: 'real',
        }
        setChartData(prev => {
          const next = [...prev, point]
          return next.slice(-CHART_MAX_POINTS)
        })
      }
      setLastUpdated(new Date())
    }

    if (event === 'motor:command') {
      setWroomData(prev => prev ? { ...prev, mode: data.mode, motorsRunning: data.motorsRunning } : null)
    }

    if (event === 'device:status') {
      setDevices(prev => {
        const existing = prev.find(d => d.deviceId === data.deviceId)
        if (existing) {
          return prev.map(d =>
            d.deviceId === data.deviceId ? { ...d, ...data } : d
          )
        }
        return [...prev, data]
      })
    }

    if (event === 'alert:created') {
      setAlerts(prev => [data, ...prev])
    }

    if (event === 'alert:updated') {
      setAlerts(prev =>
        prev.map(a => (a.id === data.id ? { ...a, ...data } : a))
      )
    }

    if (event === 'mission:updated') {
      setActiveMission(data.status === 'active' ? data : null)
    }
  }, [])

  const wsStatus = useWebSocket(handleWsEvent)

  const refresh = useCallback(() => {
    setLoading(true)
    fetchInitial()
    fetchDiagnostics()
  }, [fetchInitial, fetchDiagnostics])

  const executeMotorCommand = useCallback(async (cmd) => {
    try {
      const res = await sendMotorCommand(cmd)
      if (res && res.cmd) {
        setWroomData(prev => prev ? { ...prev, mode: res.mode, motorsRunning: res.motorsRunning } : null)
      }
      return res
    } catch (err) {
      console.error('Motor command failed:', err)
      throw err
    }
  }, [])

  // Derived connection states
  const wroomConnectionState = deriveDeviceState(wroomReceivedAt, hadWroomData)

  const cameraTimestampMs = diagnostics?.camera?.lastFrameTimestamp
    ? diagnostics.camera.lastFrameTimestamp * 1000
    : null
  const hadCameraData = (diagnostics?.camera?.totalFrames || 0) > 0
  const cameraConnectionState = deriveDeviceState(cameraTimestampMs, hadCameraData)

  return {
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
    // Live WROOM UDP telemetry
    wroomData,
    wroomReceivedAt,
    wroomConnectionState,
    wroomFreshness: () => wroomConnectionState,
    // Live Diagnostics
    diagnostics,
    cameraConnectionState,
    // Motor control
    executeMotorCommand,
  }
}
