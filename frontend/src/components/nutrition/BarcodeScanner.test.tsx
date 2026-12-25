import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ComponentProps, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BarcodeScanner } from './BarcodeScanner'

// Only reached when there is no native BarcodeDetector: the zxing-wasm fallback, whose wasm jsdom cannot load.
const zxing = vi.hoisted(() => ({ prepareZXingModule: vi.fn() }))
vi.mock('barcode-detector/ponyfill', () => ({ prepareZXingModule: zxing.prepareZXingModule, BarcodeDetector: class {} }))

type ScannerProps = ComponentProps<typeof BarcodeScanner>

/** The scanner with its typed value held the way the page holds it. */
function Scanner(props: Pick<ScannerProps, 'onDetected'> & Partial<ScannerProps>) {
  const [typed, setTyped] = useState('')
  return <BarcodeScanner paused={false} typed={typed} onTypedChange={setTyped} {...props} />
}

function setSecure(value: boolean) {
  Object.defineProperty(window, 'isSecureContext', { value, configurable: true })
}

function setMediaDevices(value: unknown) {
  Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })
}

function fakeStream() {
  const track = { stop: vi.fn() }
  return { track, stream: { getTracks: () => [track] } as unknown as MediaStream }
}

/** A working camera whose detector reads each frame with `detect`. */
function fakeCamera(detect: () => Promise<{ rawValue: string }[]>) {
  setSecure(true)
  const { track, stream } = fakeStream()
  const getUserMedia = vi.fn().mockResolvedValue(stream)
  setMediaDevices({ getUserMedia })
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      detect = detect
    },
  )
  return { track, getUserMedia }
}

const SCAN_INTERVAL_MS = 250
const nextFrames = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * SCAN_INTERVAL_MS))

describe('BarcodeScanner', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 4, configurable: true })
  })

  afterEach(() => {
    setSecure(true)
    setMediaDevices(undefined)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('explains the HTTPS address when the page is not a secure context', async () => {
    setSecure(false)
    const getUserMedia = vi.fn()
    setMediaDevices({ getUserMedia })
    const onDetected = vi.fn()
    render(<Scanner onDetected={onDetected} />)

    expect(screen.getByRole('status')).toHaveTextContent(/secure \(HTTPS\) page/)
    expect(getUserMedia).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText('Type the barcode'), '5000 1126 37922')
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }))
    expect(onDetected).toHaveBeenCalledWith('5000112637922')
  })

  it('falls back to typing when there is no camera API, and checks the typed code', async () => {
    setSecure(true)
    setMediaDevices(undefined)
    const onDetected = vi.fn()
    render(<Scanner onDetected={onDetected} />)
    expect(screen.getByRole('status')).toHaveTextContent(/cannot use the camera/)

    await userEvent.type(screen.getByLabelText('Type the barcode'), '123{Enter}')
    expect(screen.getByText('A barcode is 6 to 14 digits.')).toBeInTheDocument()
    expect(onDetected).not.toHaveBeenCalled()
  })

  it('tells the user when camera permission is denied', async () => {
    setSecure(true)
    setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError')) })
    render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/Camera access was blocked/)).toBeInTheDocument()
    expect(screen.getByLabelText('Type the barcode')).toBeInTheDocument()
  })

  it('reports no camera found', async () => {
    setSecure(true)
    setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('none', 'NotFoundError')) })
    render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/No camera was found/)).toBeInTheDocument()
  })

  it('scans with the back camera, reports the code and stops the camera', async () => {
    setSecure(true)
    const { track, stream } = fakeStream()
    const getUserMedia = vi.fn().mockResolvedValue(stream)
    setMediaDevices({ getUserMedia })
    const formats = vi.fn()
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        static getSupportedFormats = async () => ['ean_13', 'qr_code']
        constructor(options: { formats: string[] }) {
          formats(options.formats)
        }
        detect = vi.fn().mockResolvedValue([{ rawValue: '5000112637922' }])
      },
    )
    const onDetected = vi.fn()
    render(<Scanner onDetected={onDetected} />)

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5000112637922'))
    expect(onDetected).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    expect(formats).toHaveBeenCalledWith(['ean_13'])
    expect(track.stop).toHaveBeenCalled()
  })

  it('stops the camera on unmount', async () => {
    setSecure(true)
    const { track, stream } = fakeStream()
    setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn().mockResolvedValue([])
      },
    )
    const { unmount } = render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText('Point the camera at the barcode')).toBeInTheDocument()
    unmount()
    expect(track.stop).toHaveBeenCalled()
  })

  it('turns the camera off while paused and only starts it again when it is resumed', async () => {
    const { track, getUserMedia } = fakeCamera(vi.fn().mockResolvedValue([]))
    const onScanAgain = vi.fn()
    const { rerender } = render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText('Point the camera at the barcode')).toBeInTheDocument()

    rerender(<Scanner onDetected={vi.fn()} paused />)
    expect(track.stop).toHaveBeenCalled()
    expect(screen.queryByLabelText('Camera preview')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Scan again' })).not.toBeInTheDocument() // nothing to scan again for yet
    expect(screen.getByLabelText('Type the barcode')).toBeInTheDocument()

    rerender(<Scanner onDetected={vi.fn()} paused onScanAgain={onScanAgain} />)
    await userEvent.click(screen.getByRole('button', { name: 'Scan again' }))
    expect(onScanAgain).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    rerender(<Scanner onDetected={vi.fn()} />)
    expect(screen.getByText('Starting the camera…')).toBeInTheDocument()
    expect(await screen.findByText('Point the camera at the barcode')).toBeInTheDocument()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })

  it('does not offer to scan again when the camera cannot be used', () => {
    setSecure(false)
    setMediaDevices({ getUserMedia: vi.fn() })
    render(<Scanner onDetected={vi.fn()} paused onScanAgain={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent(/secure \(HTTPS\) page/)
    expect(screen.queryByRole('button', { name: 'Scan again' })).not.toBeInTheDocument()
  })

  it('reports the problem and turns the camera off when the barcode reader cannot load', async () => {
    setSecure(true)
    const { track, stream } = fakeStream()
    setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
    zxing.prepareZXingModule.mockRejectedValue(new Error('wasm did not load'))
    render(<Scanner onDetected={vi.fn()} />)

    expect(await screen.findByText(/camera could not be started/)).toBeInTheDocument()
    expect(screen.getByLabelText('Type the barcode')).toBeInTheDocument()
    expect(track.stop).toHaveBeenCalled()
  })

  it('gives up after 5 frames in a row fail to read, and falls back to typing', async () => {
    vi.useFakeTimers()
    const detect = vi.fn().mockRejectedValue(new Error('frame could not be read'))
    const { track } = fakeCamera(detect)
    render(<Scanner onDetected={vi.fn()} />)

    await nextFrames(3)
    expect(detect).toHaveBeenCalledTimes(4)
    expect(screen.getByText('Point the camera at the barcode')).toBeInTheDocument()
    expect(track.stop).not.toHaveBeenCalled()

    await nextFrames(1)
    expect(screen.getByRole('status')).toHaveTextContent(/camera could not be started/)
    expect(screen.getByLabelText('Type the barcode')).toBeInTheDocument()
    expect(track.stop).toHaveBeenCalled()

    await nextFrames(4)
    expect(detect).toHaveBeenCalledTimes(5)
  })

  it('starts the count again after a frame that reads', async () => {
    vi.useFakeTimers()
    const detect = vi.fn().mockRejectedValue(new Error('frame could not be read'))
    for (let i = 0; i < 4; i++) detect.mockRejectedValueOnce(new Error('frame could not be read'))
    detect.mockResolvedValueOnce([])
    fakeCamera(detect)
    render(<Scanner onDetected={vi.fn()} />)

    await nextFrames(8) // 4 failures, 1 good frame, 4 failures
    expect(detect).toHaveBeenCalledTimes(9)
    expect(screen.getByText('Point the camera at the barcode')).toBeInTheDocument()

    await nextFrames(1)
    expect(screen.getByRole('status')).toHaveTextContent(/camera could not be started/)
  })

  it('stops at once when the detector reports it is not supported', async () => {
    vi.useFakeTimers()
    const detect = vi.fn().mockRejectedValue(new DOMException('Barcode detection service unavailable.', 'NotSupportedError'))
    const { track } = fakeCamera(detect)
    render(<Scanner onDetected={vi.fn()} />)

    await nextFrames(4)
    expect(detect).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent(/camera could not be started/)
    expect(track.stop).toHaveBeenCalled()
  })
})
