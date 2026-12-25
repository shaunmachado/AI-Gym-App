import { CameraOff } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { SecondaryButton } from '../ui'
import {
  type CameraProblem,
  cameraProblem,
  createDetector,
  isBarcode,
  isDetectorUnavailable,
  problemFromError,
} from './detector'

const PROBLEM_TEXT: Record<CameraProblem, string> = {
  insecure:
    'The camera only works on a secure (HTTPS) page. On your phone, open the app with its https:// address, or type the barcode below.',
  unsupported: 'This browser cannot use the camera here. Type the barcode below instead.',
  denied: 'Camera access was blocked. Allow the camera for this site in your browser settings, or type the barcode below.',
  'no-camera': 'No camera was found on this device. Type the barcode below instead.',
  error: 'The camera could not be started. Type the barcode below instead.',
}

const SCAN_INTERVAL_MS = 250
// One frame that cannot be read is normal; this many in a row means the detector itself is broken.
const MAX_DETECT_FAILURES = 5

/** Live camera barcode scanner with a typed-in fallback. Calls onDetected once per scan.
 * The camera is off while `paused`: the page pauses it for a lookup and resumes it only when the user asks. */
export function BarcodeScanner({
  paused,
  typed,
  onTypedChange,
  onDetected,
  onScanAgain,
}: {
  paused: boolean
  typed: string
  onTypedChange: (value: string) => void
  onDetected: (barcode: string) => void
  /** Leave out while there is nothing to scan again for yet (a lookup is still running). */
  onScanAgain?: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const onDetectedRef = useRef(onDetected)
  const [problem, setProblem] = useState<CameraProblem | null>(cameraProblem)
  const [scanning, setScanning] = useState(false)
  const [typedError, setTypedError] = useState('')

  useEffect(() => {
    onDetectedRef.current = onDetected
  })

  useEffect(() => {
    if (problem || paused) return
    let stopped = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopCamera = () => {
      stream?.getTracks().forEach((track) => track.stop())
      stream = null
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (stopped) return stopCamera()
        const video = videoRef.current
        if (!video) return stopCamera()
        video.srcObject = stream
        await Promise.resolve(video.play()).catch(() => undefined)
        const detector = await createDetector()
        if (stopped) return
        setScanning(true)
        let failures = 0

        const tick = async () => {
          if (stopped) return
          if (video.readyState >= 2) {
            try {
              const code = (await detector.detect(video)).find((c) => isBarcode(c.rawValue))
              failures = 0
              if (code && !stopped) {
                stopped = true
                stopCamera()
                setScanning(false)
                onDetectedRef.current(code.rawValue)
                return
              }
            } catch (error) {
              failures += 1
              if (stopped) return
              if (isDetectorUnavailable(error) || failures >= MAX_DETECT_FAILURES) {
                stopped = true
                stopCamera()
                setProblem('error')
                return
              }
            }
          }
          timer = setTimeout(tick, SCAN_INTERVAL_MS)
        }
        void tick()
      } catch (error) {
        stopCamera()
        if (!stopped) setProblem(problemFromError(error))
      }
    }

    void start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stopCamera()
      setScanning(false)
    }
  }, [problem, paused])

  function submitTyped(event: FormEvent) {
    event.preventDefault()
    const code = typed.replace(/\s/g, '')
    if (!isBarcode(code)) {
      setTypedError('A barcode is 6 to 14 digits.')
      return
    }
    setTypedError('')
    onDetected(code)
  }

  return (
    <div className="space-y-4">
      {problem ? (
        <div role="status" className="flex gap-3 rounded-xl border border-line bg-surface-2 p-4 text-sm text-neutral-200">
          <CameraOff size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <p>{PROBLEM_TEXT[problem]}</p>
        </div>
      ) : paused ? (
        onScanAgain && (
          <SecondaryButton onClick={onScanAgain} className="h-12 w-full">
            Scan again
          </SecondaryButton>
        )
      ) : (
        <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
          <video
            ref={videoRef}
            aria-label="Camera preview"
            className="aspect-[4/3] w-full object-cover"
            muted
            playsInline
            autoPlay
          />
          {/* Aiming guide */}
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-accent/80" />
          <p className="absolute inset-x-0 bottom-0 bg-black/60 px-3 py-2 text-center text-sm text-neutral-200">
            {scanning ? 'Point the camera at the barcode' : 'Starting the camera…'}
          </p>
        </div>
      )}

      <form onSubmit={submitTyped} className="space-y-2" noValidate>
        <label htmlFor="typed-barcode" className="block text-sm text-muted">
          Type the barcode
        </label>
        <div className="flex gap-2">
          <input
            id="typed-barcode"
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 5000112637922"
            value={typed}
            onChange={(event) => onTypedChange(event.target.value)}
            className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-4 text-base text-neutral-100
              placeholder:text-neutral-500 focus:border-accent focus:outline-none"
          />
          <SecondaryButton type="submit" className="h-12">
            Look up
          </SecondaryButton>
        </div>
        {typedError && <p className="text-sm text-red-300">{typedError}</p>}
      </form>
    </div>
  )
}
