import React, { useState, useEffect, useCallback } from 'react'
import {
  Camera, Info, Activity, Camera as CameraIcon, RefreshCw,
  Download, CheckCircle2, AlertTriangle, Monitor, Radio
} from 'lucide-react'
import MjpegStream, { CAMERA_STATE } from '../components/MjpegStream'
import { CAMERA_STREAM_URL, CAMERA_IP } from '../config/camera'
import { getDiagnostics, captureSnapshot, getSavedSnapshots } from '../services/api'
import { fmtTime, timeAgo } from '../utils/format'

export default function CameraPage() {
  const [diagnostics, setDiagnostics]       = useState(null)
  const [clientStats, setClientStats]       = useState(null)
  const [capturing, setCapturing]           = useState(false)
  const [captureMsg, setCaptureMsg]         = useState(null)
  const [snapshots, setSnapshots]           = useState([])

  const fetchStatus = useCallback(() => {
    getDiagnostics()
      .then(d => setDiagnostics(d.data))
      .catch(() => {})
  }, [])

  const loadSavedSnapshots = useCallback(() => {
    getSavedSnapshots()
      .then(res => {
        if (res?.data && Array.isArray(res.data)) {
          setSnapshots(res.data)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    fetchStatus()
    loadSavedSnapshots()
    const interval = setInterval(fetchStatus, 2000)
    return () => clearInterval(interval)
  }, [fetchStatus, loadSavedSnapshots])

  const camDiag = diagnostics?.camera || {}
  const receiverRunning = camDiag.receiverRunning ?? false
  const totalFrames = camDiag.totalFrames ?? 0
  const frameAge = camDiag.lastFrameAgeSeconds
  const frameRate = camDiag.frameRate ?? 0.0
  const packetRate = camDiag.packetRate ?? 0.0
  const cameraStatus = camDiag.status || 'Offline'

  const handleCapture = async () => {
    setCapturing(true)
    setCaptureMsg(null)
    try {
      const resp = await captureSnapshot()
      if (resp && resp.data) {
        setSnapshots(prev => [resp.data, ...prev])
        setCaptureMsg({ ok: true, text: `Snapshot saved: ${resp.data.filename}` })
      }
    } catch (err) {
      setCaptureMsg({ ok: false, text: err.message || 'Capture failed — no frame available' })
    } finally {
      setCapturing(false)
      setTimeout(() => setCaptureMsg(null), 5000)
    }
  }

  // Active state from client decoder
  const currentState = clientStats?.state || CAMERA_STATE.CONNECTING
  const clientRenderFps = clientStats?.fps ?? 0.0
  const resolution = clientStats?.resolution

  return (
    <div className="space-y-5 max-w-4xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-white">Camera Video Feed</h1>
            {/* Direct State Badge */}
            {currentState === CAMERA_STATE.LIVE && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-950/60 border border-green-600/60 text-green-300">
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                LIVE STREAM
              </span>
            )}
            {currentState === CAMERA_STATE.NO_SIGNAL && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-yellow-950/60 border border-yellow-600/60 text-yellow-300">
                <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse" />
                NO SIGNAL
              </span>
            )}
            {currentState === CAMERA_STATE.CONNECTING && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-950/60 border border-blue-600/60 text-blue-300">
                <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                CONNECTING
              </span>
            )}
            {currentState === CAMERA_STATE.DISCONNECTED && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-950/60 border border-red-600/60 text-red-300">
                <span className="w-2 h-2 rounded-full bg-red-400" />
                DISCONNECTED
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            ESP32-CAM live stream via UDP (Port 4210) → FastAPI MJPEG endpoint → Browser HTML5 Canvas
            {CAMERA_IP && (
              <span className="ml-2 font-mono text-slate-600">
                {CAMERA_IP}:4210 → /api/camera/stream
              </span>
            )}
          </p>
        </div>

        <button
          onClick={handleCapture}
          disabled={capturing || (totalFrames === 0 && currentState !== CAMERA_STATE.LIVE)}
          className="btn-primary text-xs flex items-center gap-2"
        >
          <CameraIcon size={14} className={capturing ? 'animate-spin' : ''} />
          {capturing ? 'Capturing…' : 'Capture Snapshot'}
        </button>
      </div>

      {captureMsg && (
        <div className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
          captureMsg.ok
            ? 'bg-green-950/60 border border-green-600/50 text-green-300'
            : 'bg-red-950/60 border border-red-600/50 text-red-300'
        }`}>
          {captureMsg.ok ? <CheckCircle2 size={14} /> : <Info size={14} />}
          {captureMsg.text}
        </div>
      )}

      {/* Receiver and Browser Decoding Stats Bar */}
      <div className="card py-2.5 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs font-mono">
        <div className="flex items-center gap-1.5 font-sans">
          <span className={`inline-block w-2 h-2 rounded-full ${receiverRunning ? 'bg-green-400' : 'bg-red-500'}`} />
          <span className="text-slate-400">UDP Receiver:</span>
          <span className={receiverRunning ? 'text-green-300 font-medium' : 'text-red-400 font-medium'}>
            {receiverRunning ? 'Running' : 'Stopped'} (Port 4210)
          </span>
        </div>

        <div className="text-slate-500 font-sans">
          Stream State: <span className={`font-semibold ${
            currentState === CAMERA_STATE.LIVE ? 'text-green-400' :
            currentState === CAMERA_STATE.NO_SIGNAL ? 'text-yellow-400' :
            currentState === CAMERA_STATE.CONNECTING ? 'text-blue-400' : 'text-red-400'
          }`}>{currentState}</span>
        </div>

        <div className="text-slate-500 font-sans">
          Client Render: <span className="text-cyan-300 font-bold">{clientRenderFps.toFixed(1)} fps</span>
        </div>

        {resolution && (
          <div className="text-slate-500 font-sans">
            Resolution: <span className="text-slate-300 font-bold">{resolution.width}×{resolution.height}</span>
          </div>
        )}

        <div className="text-slate-500 font-sans">
          Server Frame Rate: <span className="text-purple-300 font-medium">{frameRate.toFixed(1)} fps</span>
        </div>

        <div className="text-slate-500 font-sans">
          Total Frames: <span className="text-slate-300">{totalFrames}</span>
        </div>

        <div className="text-slate-500 font-sans">
          UDP Packets: <span className="text-cyan-300">{camDiag.udpPacketsReceived || 0}</span>
          {packetRate > 0 && <span className="text-slate-400 ml-1">({packetRate.toFixed(1)} pkts/s)</span>}
        </div>

        {frameAge !== null && frameAge !== undefined && (
          <div className="text-slate-500 font-sans">
            Last frame: <span className="text-slate-300">{frameAge.toFixed(1)}s ago</span>
          </div>
        )}

        {camDiag.framesDiscarded > 0 && (
          <div className="text-yellow-500 font-sans">
            Discarded: <span className="font-medium">{camDiag.framesDiscarded}</span>
          </div>
        )}
      </div>

      {/* Live stream */}
      <div className="card">
        <h2 className="text-sm font-semibold text-slate-300 mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Monitor size={14} className="text-orange-400" />
            Live Camera Stream (Browser Decoded)
          </span>
          {resolution && (
            <span className="text-xs text-slate-500 font-mono">
              Hardware Resolution: {resolution.width} × {resolution.height}
            </span>
          )}
        </h2>
        <MjpegStream
          streamUrl={CAMERA_STREAM_URL}
          serverCameraStatus={cameraStatus}
          fps={frameRate}
          onStatsChange={setClientStats}
        />
      </div>

      {/* Snapshots gallery */}
      <div className="card">
        <h2 className="text-sm font-semibold text-slate-300 mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CameraIcon size={14} className="text-blue-400" />
            Captured Snapshots
          </span>
          <span className="text-xs text-slate-500 font-normal">
            {snapshots.length} saved
          </span>
        </h2>

        {snapshots.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-slate-600">
            <CameraIcon size={32} className="opacity-30 mb-2" />
            <p className="text-sm">No snapshots captured yet</p>
            <p className="text-xs mt-1">
              Click &quot;Capture Snapshot&quot; above while the live stream is active.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {snapshots.map((snap, idx) => {
              const imgUrl = snap.url || `/api/camera/snapshots/${snap.filename}`
              return (
                <div key={idx} className="bg-slate-900 border border-slate-800 rounded p-2 text-xs">
                  <a
                    href={imgUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block relative aspect-video bg-black rounded overflow-hidden mb-1.5"
                  >
                    <img
                      src={imgUrl}
                      alt={snap.filename}
                      className="w-full h-full object-cover"
                    />
                  </a>
                  <p className="font-mono text-slate-300 truncate" title={snap.filename}>{snap.filename}</p>
                  <p className="text-slate-500 text-[10px] mt-0.5">{fmtTime(snap.capturedAt)} · {snap.sizeBytes} B</p>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Technical architecture notes */}
      <div className="card border-slate-700/50">
        <div className="flex items-start gap-3">
          <Info size={15} className="text-slate-500 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs text-slate-400">
            <p>
              Stream pipeline: <code className="text-slate-300">ESP32-CAM → UDP 4210 → FastAPI Frame Reassembler → MJPEG /api/camera/stream → Fetch ReadableStream → HTML5 Canvas</code>
            </p>
            <p>
              The 20-byte binary header with magic <code className="text-slate-300">0x52514356</code> (RQCV) is validated per packet. Completed JPEGs verify SOI (<code className="text-slate-300">0xFFD8</code>) and EOI (<code className="text-slate-300">0xFFD9</code>) markers. Browser-side rendering extracts frames directly from the stream reader and paints to the GPU canvas with zero buffer drift.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
