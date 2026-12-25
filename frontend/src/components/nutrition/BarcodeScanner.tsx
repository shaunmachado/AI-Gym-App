import { CameraOff, ImageUp } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button, SecondaryButton } from '../ui'
import {
  type CameraProblem,
  cameraProblem,
  createDetector,
  isBarcode,
  isDetectorUnavailable,
  problemFromError,
} from './detector'
import { type PictureProblem, readPictureBarcode } from './pictureScan'

const PROBLEM_TEXT: Record<CameraProblem, string> = {
  insecure:
    'The live camera only works on a secure (HTTPS) page. Taking or choosing a photo of the barcode works without it, or type the barcode below.',
  unsupported: 'This browser cannot use the camera here. Choose a picture of the barcode, or type the barcode below.',
  denied:
    'Camera access was blocked. Allow the camera for this site in your browser settings, choose a picture of the barcode, or type the barcode below.',
  'no-camera': 'No camera was found on this device. Choose a picture of the barcode, or type the barcode below.',
  error: 'The camera could not be started. Choose a picture of the barcode, or type the barcode below.',
}

const PICTURE_TEXT: Record<PictureProblem, string> = {
  'not-image': 'That is not a picture. Choose a photo or a screenshot of the barcode.',
  unreadable: 'This picture could not be opened. Try it as a JPEG or PNG file.',
  'no-barcode':
    'No barcode was found in this picture. Try a sharper, closer picture with the whole barcode visible, or type the digits below.',
  'not-product':
    'The code in this picture is not a product barcode. Use the barcode with 8, 12 or 13 digits under its bars, or type the digits below.',
  reader: 'The barcode reader could not be started. Type the barcode below instead.',
}

const SCAN_INTERVAL_MS = 250
// One frame that cannot be read is normal; this many in a row means the detector itself is broken.
const MAX_DETECT_FAILURES = 5

const carriesFiles = (event: { dataTransfer: DataTransfer | null }) => Array.from(event.dataTransfer?.types ?? []).includes('Files')

/** A place that takes pasted text itself: a field or other editable text. */
const takesText = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)

/** Barcode scanner: the live camera, a picture of the barcode (chosen, pasted or dropped, and read
 * on the device) and a typed-in fallback. Calls onDetected once per scan.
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
  /** Leave out while there is nothing to scan again for yet (a lookup is still running): until then no picture is read either. */
  onScanAgain?: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const onDetectedRef = useRef(onDetected)
  const scanPictureRef = useRef(scanPicture)
  const stopCameraRef = useRef(() => {})
  const pictureRead = useRef<AbortController | null>(null)
  const [problem, setProblem] = useState<CameraProblem | null>(cameraProblem)
  const [scanning, setScanning] = useState(false)
  const [typedError, setTypedError] = useState('')
  const [picture, setPicture] = useState<'idle' | 'reading' | PictureProblem>('idle')
  const [dragging, setDragging] = useState(false)
  // Paused with nothing to scan again for yet: the page is looking a code up, and a picture must not start a second lookup.
  const lookupRunning = paused && !onScanAgain

  useEffect(() => {
    onDetectedRef.current = onDetected
    scanPictureRef.current = scanPicture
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
    const stop = () => {
      stopped = true
      clearTimeout(timer)
      stopCamera()
      setScanning(false)
    }
    stopCameraRef.current = stop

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
                stop()
                cancelPicture()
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
    return stop
  }, [problem, paused])

  useEffect(() => {
    // A pasted picture is read wherever the focus is; pasted text is left to the field it was pasted into.
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData
      if (!data?.files?.length) return
      // Digits copied from a spreadsheet or a web page come with a picture of them: in a field the text is what was meant.
      if (takesText(event.target) && Array.from(data.types ?? []).includes('text/plain')) return
      event.preventDefault()
      void scanPictureRef.current(data.files)
    }
    // A picture dropped beside the scanner would be opened by the browser in place of the app, and what was
    // being logged lost. While the scanner is shown a dropped file is taken anywhere on the page.
    const onDragOver = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault()
    }
    const onDrop = (event: DragEvent) => {
      // Dropped on the scanner itself, its own handler below has taken it already.
      if (!carriesFiles(event) || event.defaultPrevented) return
      event.preventDefault()
      setDragging(false)
      void scanPictureRef.current(event.dataTransfer?.files ?? null)
    }
    document.addEventListener('paste', onPaste)
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('drop', onDrop)
      pictureRead.current?.abort()
    }
  }, [])

  /** A code from the camera or the typed box ends a picture that is still being read, so one scan reports once. */
  function cancelPicture() {
    pictureRead.current?.abort()
    pictureRead.current = null
    setPicture('idle')
  }

  /** Read the first picture among the files. The newest picture wins over one that is still being read. */
  async function scanPicture(files: FileList | null) {
    const all = Array.from(files ?? [])
    const file = all.find((f) => f.type.startsWith('image/')) ?? all[0]
    if (!file || lookupRunning) return
    cancelPicture()
    const read = new AbortController()
    pictureRead.current = read
    setPicture('reading')
    const result = await readPictureBarcode(file, read.signal)
    if (!result || read.signal.aborted) return
    pictureRead.current = null
    if ('problem' in result) return setPicture(result.problem)
    setPicture('idle')
    stopCameraRef.current()
    onDetectedRef.current(result.barcode)
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault()
    const code = typed.replace(/\s/g, '')
    if (!isBarcode(code)) {
      setTypedError('A barcode is 6 to 14 digits.')
      return
    }
    setTypedError('')
    cancelPicture()
    onDetected(code)
  }

  const PictureButton = problem ? Button : SecondaryButton

  return (
    <div
      className={`space-y-4 rounded-xl ${dragging ? 'outline-2 outline-offset-4 outline-accent outline-dashed' : ''}`}
      onDragOver={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault() // without this the browser opens the dropped picture in place of the app
        setDragging(!lookupRunning)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setDragging(false)
        void scanPicture(event.dataTransfer.files)
      }}
    >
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

      <div className="space-y-2">
        {/* No `capture`: a phone then offers both its camera and its photo library. */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="Picture of the barcode"
          className="hidden"
          onChange={(event) => {
            void scanPicture(event.target.files)
            event.target.value = '' // so choosing the same file again is a change too
          }}
        />
        <PictureButton
          type="button"
          disabled={lookupRunning}
          onClick={() => fileRef.current?.click()}
          className="flex h-12 w-full items-center justify-center gap-2"
        >
          <ImageUp size={18} aria-hidden />
          Choose a picture
        </PictureButton>
        <p className="text-sm text-muted">
          Take or choose a photo of the barcode. It is read on this device and never uploaded.
          <span className="hidden pointer-fine:inline"> You can also paste a picture, or drop one here.</span>
        </p>
        <div aria-live="polite">
          {picture === 'reading' ? (
            <p className="text-sm text-neutral-200">Reading the picture…</p>
          ) : (
            picture !== 'idle' && <p className="text-sm text-red-300">{PICTURE_TEXT[picture]}</p>
          )}
        </div>
      </div>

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
