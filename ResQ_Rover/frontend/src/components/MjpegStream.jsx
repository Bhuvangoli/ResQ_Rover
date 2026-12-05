/**
 * MjpegStream — High-performance browser-side camera decoding and rendering.
 *
 * Pipeline Architecture:
 * ───────────────────────
 * ESP32-CAM (UDP:4210) → FastAPI Reassembler → MJPEG (/api/camera/stream)
 *   → Fetch ReadableStream → JPEG Boundary & Marker Parser
 *   → Off-thread createImageBitmap() (or Image fallback)
 *   → HTML5 <canvas> direct 2D GPU render.
 *
 * States:
 * ───────
 * - Connecting:   Stream request is being established with backend.
 * - Live:         Frames are actively arriving and rendering (<2.5s age).
 * - No Signal:    Stream HTTP connection is alive, but no video packets
 *                 are arriving from ESP32-CAM (>2.5s age or receiver waiting).
 * - Disconnected: Backend stream is unreachable or connection dropped.
 *
 * Features:
 * ─────────
 * - Minimal latency: Drops stale buffered frames when backlog occurs.
 * - Client-measured render FPS counter (1-second rolling window).
 * - Native frame resolution detection (width × height).
 * - Exponential backoff auto-reconnect with countdown.
 * - Visibility change detection (pauses when hidden, auto-reconnects on focus).
 * - Quick snapshot capture directly from canvas.
 */

import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  VideoOff, RefreshCw, Radio, Loader, Camera as CameraIcon,
  Maximize2, Check, AlertCircle, Signal
} from 'lucide-react'
import { buildStreamUrl, CAMERA_STREAM_URL } from '../config/camera'

export const CAMERA_STATE = {
  CONNECTING:   'Connecting',
  LIVE:         'Live',
  NO_SIGNAL:    'No Signal',
  DISCONNECTED: 'Disconnected',
}

// Backward compatibility alias
export const STREAM_STATUS = {
  CONNECTING:   CAMERA_STATE.CONNECTING,
  LIVE:         CAMERA_STATE.LIVE,
  WAITING:      CAMERA_STATE.NO_SIGNAL,
  NO_SIGNAL:    CAMERA_STATE.NO_SIGNAL,
  OFFLINE:      CAMERA_STATE.DISCONNECTED,
  DISCONNECTED: CAMERA_STATE.DISCONNECTED,
  RECONNECTING: CAMERA_STATE.CONNECTING,
}

const NO_SIGNAL_THRESHOLD_MS = 2500
const WATCHDOG_INTERVAL_MS   = 400
const BACKOFF_BASE_MS        = 1000
const BACKOFF_MAX_MS         = 10000
const BACKOFF_MULTIPLIER     = 2

/**
 * High-performance sliding byte buffer for MJPEG chunks.
 * Avoids per-chunk memory reallocations.
 */
class StreamBuffer {
  constructor(initialCapacity = 256 * 1024) {
    this.buf = new Uint8Array(initialCapacity)
    this.length = 0
  }

  append(chunk) {
    if (this.length + chunk.length > this.buf.length) {
      const newCap = Math.max(this.buf.length * 2, this.length + chunk.length + 65536)
      const newBuf = new Uint8Array(newCap)
      newBuf.set(this.buf.subarray(0, this.length), 0)
      this.buf = newBuf
    }
    this.buf.set(chunk, this.length)
    this.length += chunk.length
  }

  consume(bytesCount) {
    if (bytesCount >= this.length) {
      this.length = 0
    } else {
      this.buf.copyWithin(0, bytesCount, this.length)
      this.length -= bytesCount
    }
  }
}

/**
 * Extracts the next complete JPEG frame from the stream buffer.
 * Supports both Content-Length headers and raw SOI/EOI marker scanning.
 */
function extractNextFrame(sb) {
  const buf = sb.buf
  const len = sb.length
  if (len < 8) return null

  // 1. Check for header delimiter \r\n\r\n
  let headerEnd = -1
  for (let i = 0; i < len - 3; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) {
      headerEnd = i + 4
      break
    }
  }

  if (headerEnd !== -1) {
    // Attempt Content-Length extraction
    const headerBytes = buf.subarray(0, headerEnd)
    const headerStr = new TextDecoder().decode(headerBytes)
    const match = headerStr.match(/content-length:\s*(\d+)/i)

    if (match) {
      const contentLength = parseInt(match[1], 10)
      if (contentLength > 0 && len >= headerEnd + contentLength) {
        const jpegBytes = buf.slice(headerEnd, headerEnd + contentLength)
        let consumeBytes = headerEnd + contentLength
        // Skip trailing \r\n after JPEG payload
        if (consumeBytes + 1 < len && buf[consumeBytes] === 13 && buf[consumeBytes + 1] === 10) {
          consumeBytes += 2
        }
        sb.consume(consumeBytes)

        // Validate SOI and EOI markers
        if (
          jpegBytes.length >= 4 &&
          jpegBytes[0] === 0xff &&
          jpegBytes[1] === 0xd8 &&
          jpegBytes[jpegBytes.length - 2] === 0xff &&
          jpegBytes[jpegBytes.length - 1] === 0xd9
        ) {
          return jpegBytes
        }
      }
      return null // Waiting for complete frame payload
    }
  }

  // 2. Fallback: Search directly for SOI (0xFF, 0xD8) and EOI (0xFF, 0xD9)
  let soiIdx = -1
  for (let i = 0; i < len - 1; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd8) {
      soiIdx = i
      break
    }
  }

  if (soiIdx === -1) {
    // No SOI found; purge stale noise if buffer grows
    if (len > 8192) sb.consume(len - 4)
    return null
  }

  // If there are garbage bytes before SOI and no headers, discard them
  if (soiIdx > 0 && headerEnd === -1) {
    sb.consume(soiIdx)
    return extractNextFrame(sb)
  }

  let eoiIdx = -1
  for (let i = soiIdx + 2; i < len - 1; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd9) {
      eoiIdx = i
      break
    }
  }

  if (eoiIdx !== -1) {
    const jpegBytes = buf.slice(soiIdx, eoiIdx + 2)
    let consumeBytes = eoiIdx + 2
    if (consumeBytes + 1 < len && buf[consumeBytes] === 13 && buf[consumeBytes + 1] === 10) {
      consumeBytes += 2
    }
    sb.consume(consumeBytes)
    return jpegBytes
  }

  return null
}

function StatusPill({ state, fps, resolution, lastActiveTime }) {
  const configs = {
    [CAMERA_STATE.CONNECTING]: {
      dot: 'bg-blue-400 animate-pulse',
      text: 'text-blue-300',
      label: 'Connecting',
    },
    [CAMERA_STATE.LIVE]: {
      dot: 'bg-green-400 animate-pulse',
      text: 'text-green-300',
      label: 'Live',
    },
    [CAMERA_STATE.NO_SIGNAL]: {
      dot: 'bg-yellow-400 animate-pulse',
      text: 'text-yellow-300',
      label: 'No Signal',
    },
    [CAMERA_STATE.DISCONNECTED]: {
      dot: 'bg-red-500',
      text: 'text-red-400',
      label: 'Disconnected',
    },
  }

  const { dot, text, label } = configs[state] || configs[CAMERA_STATE.DISCONNECTED]

  return (
    <div className="flex items-center gap-2 text-xs">
      <span className={`inline-block w-2 h-2 rounded-full ${dot}`} />
      <span className={`font-bold ${text}`}>{label}</span>

      {state === CAMERA_STATE.LIVE && fps != null && fps > 0 && (
        <span className="text-cyan-400 font-mono font-medium">
          {fps.toFixed(1)} fps
        </span>
      )}

      {state === CAMERA_STATE.LIVE && resolution && (
        <span className="text-slate-400 font-mono text-[11px] bg-slate-800/80 px-1.5 py-0.5 rounded border border-slate-700/50">
          {resolution.width}×{resolution.height}
        </span>
      )}

      {lastActiveTime && state !== CAMERA_STATE.LIVE && (
        <span className="text-slate-500 text-[11px]">
          · last frame {new Date(lastActiveTime).toLocaleTimeString()}
        </span>
      )}
    </div>
  )
}

function StreamOverlay({ state, onRetry, reconnectInSec }) {
  if (state === CAMERA_STATE.LIVE) return null

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 backdrop-blur-[2px] rounded-lg p-6 text-center select-none z-10">
      {state === CAMERA_STATE.DISCONNECTED ? (
        <>
          <div className="w-12 h-12 rounded-full bg-red-950/70 border border-red-600/40 flex items-center justify-center">
            <VideoOff size={24} className="text-red-400" />
          </div>
          <div className="space-y-1">
            <p className="text-sm text-slate-100 font-bold">Camera Disconnected</p>
            <p className="text-xs text-slate-400 max-w-sm">
              Backend camera stream at <code>/api/camera/stream</code> is currently unreachable.
              {reconnectInSec != null && reconnectInSec > 0 && (
                <span className="text-yellow-400 font-medium ml-1">
                  Reconnecting in {reconnectInSec}s…
                </span>
              )}
            </p>
          </div>
          <button
            onClick={onRetry}
            className="mt-2 btn-secondary text-xs flex items-center gap-1.5 px-3 py-1.5"
          >
            <RefreshCw size={12} />
            Retry Connection Now
          </button>
        </>
      ) : state === CAMERA_STATE.NO_SIGNAL ? (
        <>
          <div className="w-12 h-12 rounded-full bg-yellow-950/70 border border-yellow-600/40 flex items-center justify-center">
            <Radio size={24} className="text-yellow-400 animate-pulse" />
          </div>
          <div className="space-y-1">
            <p className="text-sm text-yellow-300 font-bold">No Signal — Waiting for ESP32-CAM</p>
            <p className="text-xs text-slate-400 max-w-sm">
              Backend stream is connected, but no video packets are currently arriving from the
              ESP32-CAM on UDP port 4210. Verify camera power, antenna, and Wi-Fi link.
            </p>
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[11px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
              UDP Port: 4210
            </span>
            <span className="text-[11px] font-mono text-yellow-400 bg-yellow-950/50 px-2 py-0.5 rounded border border-yellow-800/40">
              Awaiting Packets
            </span>
          </div>
        </>
      ) : (
        <>
          <Loader size={32} className="text-blue-400 animate-spin" />
          <div className="space-y-1">
            <p className="text-sm text-slate-200 font-bold">Connecting to Camera Stream…</p>
            <p className="text-xs text-slate-400 max-w-sm">
              Opening MJPEG stream connection to FastAPI backend.
            </p>
          </div>
        </>
      )}
    </div>
  )
}

export default function MjpegStream({
  streamUrl = CAMERA_STREAM_URL,
  className = '',
  serverCameraStatus = null,
  fps = null,
  onStatsChange = null,
}) {
  const [cameraState, setCameraState]       = useState(CAMERA_STATE.CONNECTING)
  const [clientFps, setClientFps]           = useState(0.0)
  const [resolution, setResolution]         = useState(null)
  const [lastActiveTime, setLastActiveTime] = useState(null)
  const [reconnectCountdown, setReconnectCountdown] = useState(null)
  const [snapshotFeedback, setSnapshotFeedback]     = useState(false)

  const canvasRef        = useRef(null)
  const abortCtrlRef     = useRef(null)
  const isMountedRef     = useRef(true)
  const isConnectedRef   = useRef(false)
  const failureCountRef  = useRef(0)
  const retryTimerRef    = useRef(null)
  const countdownTimerRef= useRef(null)

  // Diagnostics & Watchdog tracking
  const frameTimesRef       = useRef([])
  const lastFrameTimeRef    = useRef(0)
  const totalDecodedRef     = useRef(0)
  const connectStartTimeRef = useRef(0)

  // Clean all active reconnection timers
  const clearTimers = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current)
      countdownTimerRef.current = null
    }
    setReconnectCountdown(null)
  }, [])

  // Decode a JPEG buffer and render directly to the HTML5 canvas
  const renderJpegFrame = useCallback(async (jpegBytes) => {
    if (!isMountedRef.current) return

    try {
      const blob = new Blob([jpegBytes], { type: 'image/jpeg' })

      let width = 0
      let height = 0

      if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
        // High-performance asynchronous GPU bitmap decoding off the main thread
        const bitmap = await createImageBitmap(blob)
        width = bitmap.width
        height = bitmap.height

        if (canvasRef.current && isMountedRef.current) {
          const canvas = canvasRef.current
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width
            canvas.height = height
          }
          const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true })
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0)
          }
        }
        bitmap.close()
      } else {
        // Standard Image fallback
        await new Promise((resolve, reject) => {
          const url = URL.createObjectURL(blob)
          const img = new Image()
          img.onload = () => {
            width = img.naturalWidth
            height = img.naturalHeight
            if (canvasRef.current && isMountedRef.current) {
              const canvas = canvasRef.current
              if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width
                canvas.height = height
              }
              const ctx = canvas.getContext('2d', { alpha: false })
              if (ctx) {
                ctx.drawImage(img, 0, 0)
              }
            }
            URL.revokeObjectURL(url)
            resolve()
          }
          img.onerror = (e) => {
            URL.revokeObjectURL(url)
            reject(e)
          }
          img.src = url
        })
      }

      const now = performance.now()
      lastFrameTimeRef.current = Date.now()
      totalDecodedRef.current += 1

      // Track rolling timestamps for client FPS calculation
      frameTimesRef.current = frameTimesRef.current.filter(t => now - t < 1000)
      frameTimesRef.current.push(now)

      setCameraState(CAMERA_STATE.LIVE)
      setLastActiveTime(Date.now())
      setResolution(prev => (prev?.width === width && prev?.height === height ? prev : { width, height }))
    } catch {
      // Discard corrupted or partial decode attempts
    }
  }, [])

  // Establish fetch ReadableStream connection to MJPEG stream
  const connect = useCallback(async () => {
    if (!isMountedRef.current) return
    clearTimers()

    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort()
      abortCtrlRef.current = null
    }

    const abortCtrl = new AbortController()
    abortCtrlRef.current = abortCtrl

    const url = buildStreamUrl(streamUrl)
    setCameraState(CAMERA_STATE.CONNECTING)
    connectStartTimeRef.current = Date.now()

    try {
      const response = await fetch(url, {
        signal: abortCtrl.signal,
        cache: 'no-store',
        headers: { Accept: 'multipart/x-mixed-replace, image/jpeg, */*' },
      })

      if (!response.ok || !response.body) {
        throw new Error(`Stream responded with HTTP ${response.status}`)
      }

      isConnectedRef.current = true
      failureCountRef.current = 0

      const reader = response.body.getReader()
      const streamBuf = new StreamBuffer()

      while (isMountedRef.current && !abortCtrl.signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break

        if (value && value.length > 0) {
          streamBuf.append(value)

          // Drain complete frames from the buffer
          // To ensure minimum latency, we extract all available frames and render the latest
          let latestFrame = null
          let frame = null
          while ((frame = extractNextFrame(streamBuf)) !== null) {
            latestFrame = frame
          }

          if (latestFrame) {
            await renderJpegFrame(latestFrame)
          }
        }
      }
    } catch (err) {
      if (abortCtrl.signal.aborted) return
    } finally {
      isConnectedRef.current = false
      if (isMountedRef.current && !abortCtrl.signal.aborted) {
        handleStreamDisconnect()
      }
    }
  }, [streamUrl, clearTimers, renderJpegFrame])

  // Handle stream disconnection and trigger exponential backoff auto-reconnect
  const handleStreamDisconnect = useCallback(() => {
    setCameraState(CAMERA_STATE.DISCONNECTED)
    failureCountRef.current += 1

    const delayMs = Math.min(
      BACKOFF_BASE_MS * Math.pow(BACKOFF_MULTIPLIER, Math.max(0, failureCountRef.current - 1)),
      BACKOFF_MAX_MS
    )

    let remainingSec = Math.ceil(delayMs / 1000)
    setReconnectCountdown(remainingSec)

    countdownTimerRef.current = setInterval(() => {
      remainingSec -= 1
      if (remainingSec <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current)
        setReconnectCountdown(null)
      } else {
        setReconnectCountdown(remainingSec)
      }
    }, 1000)

    retryTimerRef.current = setTimeout(() => {
      clearTimers()
      connect()
    }, delayMs)
  }, [clearTimers, connect])

  // Manual immediate reconnect trigger
  const handleManualRetry = useCallback(() => {
    failureCountRef.current = 0
    clearTimers()
    connect()
  }, [clearTimers, connect])

  // Quick snapshot directly from canvas
  const handleQuickSnapshot = useCallback(() => {
    if (!canvasRef.current) return
    try {
      const dataUrl = canvasRef.current.toDataURL('image/jpeg', 0.95)
      const link = document.createElement('a')
      link.href = dataUrl
      link.download = `resq_camera_${Date.now()}.jpg`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)

      setSnapshotFeedback(true)
      setTimeout(() => setSnapshotFeedback(false), 2000)
    } catch {
      // Ignored
    }
  }, [])

  // Sync with server-reported status if provided
  useEffect(() => {
    if (!serverCameraStatus) return
    const s = serverCameraStatus.toLowerCase()
    if (s === 'offline' && cameraState === CAMERA_STATE.LIVE && Date.now() - lastFrameTimeRef.current > NO_SIGNAL_THRESHOLD_MS) {
      setCameraState(CAMERA_STATE.NO_SIGNAL)
    }
  }, [serverCameraStatus, cameraState])

  // Watchdog timer: monitors frame freshness and calculates client rendering FPS
  useEffect(() => {
    const interval = setInterval(() => {
      if (!isMountedRef.current) return

      const now = performance.now()
      const rollingFps = frameTimesRef.current.filter(t => now - t < 1000).length
      setClientFps(rollingFps)

      if (isConnectedRef.current) {
        const timeSinceLastFrame = Date.now() - lastFrameTimeRef.current

        if (totalDecodedRef.current === 0) {
          // Connected to stream, but waiting for initial frame
          if (Date.now() - connectStartTimeRef.current > NO_SIGNAL_THRESHOLD_MS) {
            setCameraState(CAMERA_STATE.NO_SIGNAL)
          }
        } else if (timeSinceLastFrame > NO_SIGNAL_THRESHOLD_MS) {
          // Previously had frames, but video stream stalled
          setCameraState(CAMERA_STATE.NO_SIGNAL)
        } else {
          setCameraState(CAMERA_STATE.LIVE)
        }
      }

      if (onStatsChange) {
        onStatsChange({
          state: cameraState,
          fps: rollingFps,
          resolution,
          totalFrames: totalDecodedRef.current,
          lastActiveTime,
        })
      }
    }, WATCHDOG_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [cameraState, resolution, lastActiveTime, onStatsChange])

  // Handle tab visibility change
  useEffect(() => {
    function onVisibilityChange() {
      if (!isMountedRef.current) return
      if (document.visibilityState === 'visible') {
        if (!isConnectedRef.current) {
          handleManualRetry()
        }
      } else {
        if (abortCtrlRef.current) {
          abortCtrlRef.current.abort()
        }
        clearTimers()
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [handleManualRetry, clearTimers])

  // Mount/unmount lifecycle
  useEffect(() => {
    isMountedRef.current = true
    connect()

    return () => {
      isMountedRef.current = false
      if (abortCtrlRef.current) {
        abortCtrlRef.current.abort()
      }
      clearTimers()
    }
  }, [connect, clearTimers])

  const effectiveFps = clientFps > 0 ? clientFps : fps

  return (
    <div className={`space-y-2.5 ${className}`}>
      {/* Video Canvas Container */}
      <div className="relative bg-black rounded-lg overflow-hidden aspect-video border border-slate-800 shadow-inner group">
        <canvas
          ref={canvasRef}
          className="w-full h-full object-contain block select-none"
        />

        {/* State Overlays */}
        <StreamOverlay
          state={cameraState}
          onRetry={handleManualRetry}
          reconnectInSec={reconnectCountdown}
        />

        {/* In-video HUD Controls (visible on hover when Live) */}
        {cameraState === CAMERA_STATE.LIVE && (
          <div className="absolute top-2 right-2 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-20">
            <button
              onClick={handleQuickSnapshot}
              className="bg-black/70 hover:bg-black text-slate-200 hover:text-white px-2 py-1 rounded text-xs flex items-center gap-1.5 border border-slate-700/80 backdrop-blur-sm"
              title="Download Snapshot"
            >
              {snapshotFeedback ? (
                <>
                  <Check size={12} className="text-green-400" />
                  <span className="text-green-400 text-[11px]">Saved</span>
                </>
              ) : (
                <>
                  <CameraIcon size={12} />
                  <span className="text-[11px]">Snapshot</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Camera Status & Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <StatusPill
          state={cameraState}
          fps={effectiveFps}
          resolution={resolution}
          lastActiveTime={lastActiveTime}
        />

        <div className="flex items-center gap-3">
          <span
            className="text-xs text-slate-600 font-mono truncate max-w-56 hidden sm:inline"
            title={streamUrl}
          >
            {streamUrl}
          </span>

          <button
            onClick={handleManualRetry}
            className="text-slate-500 hover:text-slate-200 transition-colors p-1 rounded hover:bg-slate-800"
            title="Force stream reconnect"
            aria-label="Force stream reconnect"
          >
            <RefreshCw size={13} className={cameraState === CAMERA_STATE.CONNECTING ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
    </div>
  )
}
