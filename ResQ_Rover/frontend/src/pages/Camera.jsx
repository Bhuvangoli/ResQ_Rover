import React, { useState, useEffect } from 'react'
import { Camera, VideoOff, RefreshCw, Info, AlertCircle } from 'lucide-react'
import { getHealth } from '../services/api'

export default function CameraPage() {
  const [streamUrl, setStreamUrl] = useState('')
  const [streamStatus, setStreamStatus] = useState('unconfigured')
  const [cameraInfo, setCameraInfo] = useState(null)
  const [checkingStream, setCheckingStream] = useState(false)

  useEffect(() => {
    getHealth().then(r => {
      const dash = r.data || {}
      // Camera stream URL and status come from backend
      setStreamUrl('')  // Backend would supply this via /api/dashboard
      setCameraInfo(dash)
    }).catch(() => {})
  }, [])

  function handleStreamError() {
    setStreamStatus('error')
  }

  function handleStreamLoad() {
    setStreamStatus('connected')
  }

  async function testStream() {
    if (!streamUrl) return
    setCheckingStream(true)
    setStreamStatus('checking')
    // The browser will indicate success/failure via the img load/error events
    setTimeout(() => {
      setCheckingStream(false)
    }, 5000)
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-white">Camera</h1>
        <p className="text-sm text-slate-500 mt-0.5">Live stream and snapshot viewer</p>
      </div>

      {/* Camera status panel */}
      <div className="card border-yellow-700/50 bg-yellow-950/10">
        <div className="flex items-start gap-3">
          <Info size={18} className="text-yellow-400 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <p className="text-sm font-semibold text-yellow-300">Camera Stream — Integration Pending</p>
            <p className="text-sm text-slate-400">
              The current ESP32-CAM firmware writes captured frames to the SD card as raw RGB565 files.
              It does not currently expose an HTTP MJPEG stream or transmit snapshots to the backend.
            </p>
            <p className="text-sm text-slate-400">
              Camera transport will be implemented once the firmware MJPEG server or snapshot endpoint is confirmed.
            </p>
            <ul className="text-xs text-slate-500 space-y-1 ml-3">
              <li>• Current firmware: ESP32-CAM, OV2640, RGB565 to SD card</li>
              <li>• No HTTP stream endpoint confirmed</li>
              <li>• Snapshot bytes not transmitted to backend yet</li>
              <li>• See <code className="text-slate-400">docs/HARDWARE_INTEGRATION.md</code> for integration plan</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Stream viewer — shown only if URL configured */}
      <div className="card">
        <h2 className="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
          <Camera size={14} />
          Camera Stream
        </h2>

        {streamUrl ? (
          <div className="space-y-3">
            <div className="relative bg-black rounded-lg overflow-hidden aspect-video flex items-center justify-center">
              {streamStatus === 'error' ? (
                <div className="flex flex-col items-center gap-2 text-slate-500">
                  <VideoOff size={40} className="opacity-40" />
                  <p className="text-sm">Stream unavailable</p>
                  <p className="text-xs">{streamUrl}</p>
                </div>
              ) : (
                <img
                  src={streamUrl}
                  alt="Camera stream"
                  className="w-full h-full object-contain"
                  onError={handleStreamError}
                  onLoad={handleStreamLoad}
                />
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className={`status-dot ${streamStatus === 'connected' ? 'bg-green-400' : 'bg-slate-500'}`} />
              <span className="text-xs text-slate-400 capitalize">{streamStatus}</span>
              <button onClick={testStream} className="btn-secondary text-xs ml-auto flex items-center gap-1">
                <RefreshCw size={12} />
                Test Stream
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-12 gap-4">
            <VideoOff size={48} className="text-slate-600 opacity-40" />
            <div className="text-center">
              <p className="text-slate-400 font-medium">No stream URL configured</p>
              <p className="text-sm text-slate-600 mt-1">
                Configure <code className="text-slate-500">CAMERA_STREAM_URL</code> in the backend <code className="text-slate-500">.env</code> file once the camera endpoint is available.
              </p>
            </div>
            <div className="text-xs text-slate-600 border border-slate-700 rounded px-3 py-2">
              Example: <code>CAMERA_STREAM_URL=http://192.168.1.100/stream</code>
            </div>
          </div>
        )}
      </div>

      {/* Configure stream URL for testing */}
      <div className="card">
        <h2 className="text-sm font-semibold text-slate-300 mb-3">Test a Stream URL (Local Session)</h2>
        <p className="text-xs text-slate-500 mb-3">
          Enter a camera URL for preview. This does not persist — configure the backend .env for permanent setup.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={streamUrl}
            onChange={e => setStreamUrl(e.target.value)}
            placeholder="http://192.168.1.100/stream"
            className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-orange-500"
          />
          <button
            onClick={() => { setStreamStatus('checking'); testStream() }}
            disabled={!streamUrl}
            className="btn-primary text-sm"
          >
            Test
          </button>
          <button
            onClick={() => { setStreamUrl(''); setStreamStatus('unconfigured') }}
            className="btn-secondary text-sm"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Snapshot gallery placeholder */}
      <div className="card">
        <h2 className="text-sm font-semibold text-slate-300 mb-3">Snapshots</h2>
        <div className="flex flex-col items-center justify-center py-8 text-slate-600">
          <Camera size={32} className="opacity-30 mb-2" />
          <p className="text-sm">No snapshots received yet</p>
          <p className="text-xs mt-1">Snapshots will appear here once camera transport is configured</p>
        </div>
      </div>
    </div>
  )
}
