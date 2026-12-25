import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

type Code = { rawValue: string; format?: string }

/** A working camera whose detector reads each frame (and each picture) with `detect`. */
function fakeCamera(detect: (source: unknown) => Promise<Code[]>) {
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
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

/** A promise the test settles when it wants to. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => (resolve = settle))
  return { promise, resolve }
}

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

  it('explains that the live camera needs HTTPS and a photo does not, when the page is not a secure context', async () => {
    setSecure(false)
    const getUserMedia = vi.fn()
    setMediaDevices({ getUserMedia })
    const onDetected = vi.fn()
    render(<Scanner onDetected={onDetected} />)

    expect(screen.getByRole('status')).toHaveTextContent(/secure \(HTTPS\) page/)
    expect(screen.getByRole('status')).toHaveTextContent(/Taking or choosing a photo of the barcode works without it/)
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
    expect(screen.getByRole('status')).toHaveTextContent(/cannot use the camera here\. Choose a picture of the barcode/)

    await userEvent.type(screen.getByLabelText('Type the barcode'), '123{Enter}')
    expect(screen.getByText('A barcode is 6 to 14 digits.')).toBeInTheDocument()
    expect(onDetected).not.toHaveBeenCalled()
  })

  it('tells the user when camera permission is denied', async () => {
    setSecure(true)
    setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError')) })
    render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/Camera access was blocked/)).toHaveTextContent(/choose a picture of the barcode/)
    expect(screen.getByLabelText('Type the barcode')).toBeInTheDocument()
  })

  it('reports no camera found', async () => {
    setSecure(true)
    setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('none', 'NotFoundError')) })
    render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/No camera was found/)).toHaveTextContent(/Choose a picture of the barcode/)
  })

  it('makes the picture the main action only when the camera cannot be used', async () => {
    setSecure(false)
    setMediaDevices({ getUserMedia: vi.fn() })
    const { unmount } = render(<Scanner onDetected={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Choose a picture' })).toHaveClass('bg-accent')
    unmount()

    fakeCamera(vi.fn().mockResolvedValue([]))
    render(<Scanner onDetected={vi.fn()} />)
    expect(await screen.findByText('Point the camera at the barcode')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose a picture' })).not.toHaveClass('bg-accent')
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

  describe('reading a picture', () => {
    const COLA = { rawValue: '5449000000996', format: 'ean_13' }
    const NUTELLA = { rawValue: '3017620422003', format: 'ean_13' }
    const context = { fillRect: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn() }
    /** The size of every canvas the product reader was given. */
    let sizes: [number, number][]
    let close: ReturnType<typeof vi.fn>

    const png = () => new File(['bars'], 'barcode.png', { type: 'image/png' })
    const fileInput = () => screen.getByLabelText<HTMLInputElement>('Picture of the barcode')
    const dropped = (file: File) => ({ dataTransfer: { types: ['Files'], files: [file] } })

    /** A picture file that opens as a bitmap of this size. */
    function pictureOf(width: number, height: number) {
      vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width, height, close }))
    }

    /** A browser detector that reads product barcodes with `read` and every other kind of code with `readAny`. */
    function pictureReader(read: () => Promise<Code[]>, readAny: () => Promise<Code[]> = async () => []) {
      vi.stubGlobal(
        'BarcodeDetector',
        class {
          detect: (canvas: HTMLCanvasElement) => Promise<Code[]>
          constructor(options?: { formats: string[] }) {
            this.detect = options
              ? (canvas) => {
                  sizes.push([canvas.width, canvas.height])
                  return read()
                }
              : readAny
          }
        },
      )
    }

    beforeEach(() => {
      // No camera, as on a computer without one.
      setSecure(true)
      setMediaDevices(undefined)
      sizes = []
      close = vi.fn()
      pictureOf(800, 600)
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    })

    it('opens a file picker for pictures, without forcing the camera on a phone', async () => {
      const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
      render(<Scanner onDetected={vi.fn()} />)

      await userEvent.click(screen.getByRole('button', { name: 'Choose a picture' }))
      expect(click.mock.contexts).toEqual([fileInput()])
      expect(fileInput()).toHaveAttribute('accept', 'image/*')
      expect(fileInput()).not.toHaveAttribute('capture')
    })

    it('reads a chosen picture on the device and reports its code once', async () => {
      const reading = deferred<Code[]>()
      pictureReader(() => reading.promise)
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      expect(screen.getByText('Reading the picture…')).toBeInTheDocument()
      await waitFor(() => expect(sizes).toEqual([[800, 600]]))
      expect(onDetected).not.toHaveBeenCalled()

      reading.resolve([COLA])
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(onDetected).toHaveBeenCalledTimes(1)
      expect(screen.queryByText('Reading the picture…')).not.toBeInTheDocument()
      expect(close).toHaveBeenCalledTimes(1)
    })

    it('reads a picture pasted anywhere on the page, and leaves pasted text alone', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      const { unmount } = render(<Scanner onDetected={onDetected} />)

      expect(fireEvent.paste(screen.getByLabelText('Type the barcode'), { clipboardData: { files: [] } })).toBe(true)
      expect(createImageBitmap).not.toHaveBeenCalled()

      expect(fireEvent.paste(document.body, { clipboardData: { files: [png()] } })).toBe(false)
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(onDetected).toHaveBeenCalledTimes(1)

      unmount()
      expect(fireEvent.paste(document.body, { clipboardData: { files: [png()] } })).toBe(true)
      expect(createImageBitmap).toHaveBeenCalledTimes(1)
    })

    it('reads a picture dropped onto the scanner', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)
      const onScanner = screen.getByLabelText('Type the barcode')

      // Dragged text is not a picture: it is left to the browser.
      expect(fireEvent.dragOver(onScanner, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
      // A dragged file is taken, or the browser would open it in place of the app.
      expect(fireEvent.dragOver(onScanner, dropped(png()))).toBe(false)
      expect(fireEvent.drop(onScanner, dropped(png()))).toBe(false)

      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(onDetected).toHaveBeenCalledTimes(1)
    })

    it('leaves a paste into the barcode field alone when the clipboard has text as well as a picture', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)
      const field = screen.getByLabelText('Type the barcode')
      // Digits copied from a spreadsheet cell or a web page come with a picture of them.
      const mixed = () => ({ clipboardData: { types: ['text/plain', 'text/html', 'Files'], files: [png()] } })

      // In the field the digits are what was meant: the paste is left to the browser, and no picture is read.
      expect(fireEvent.paste(field, mixed())).toBe(true)
      await wait(50)
      expect(createImageBitmap).not.toHaveBeenCalled()
      expect(screen.queryByText('Reading the picture…')).not.toBeInTheDocument()
      expect(onDetected).not.toHaveBeenCalled()

      // Outside a field the text has nowhere to go: the picture is read.
      expect(fireEvent.paste(document.body, mixed())).toBe(false)
      await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(1))

      // A picture alone is read wherever the focus is, also in the field.
      expect(fireEvent.paste(field, { clipboardData: { types: ['Files'], files: [png()] } })).toBe(false)
      await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(2))
    })

    it('reads a picture dropped beside the scanner, so that the browser does not open it in place of the app', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      const { unmount } = render(
        <>
          <Scanner onDetected={onDetected} />
          <p>Beside the scanner</p>
        </>,
      )
      const beside = screen.getByText('Beside the scanner')

      // Dragged text is still left to the browser.
      expect(fireEvent.dragOver(beside, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
      expect(fireEvent.drop(beside, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
      // A dragged file is taken everywhere on the page; the dashed outline stays the scanner's own.
      expect(fireEvent.dragOver(beside, dropped(png()))).toBe(false)
      expect(document.querySelector('.outline-dashed')).not.toBeInTheDocument()
      expect(fireEvent.drop(beside, dropped(png()))).toBe(false)

      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(onDetected).toHaveBeenCalledTimes(1)

      // Once the scanner is gone the page is the browser's again.
      unmount()
      expect(fireEvent.dragOver(document.body, dropped(png()))).toBe(true)
      expect(fireEvent.drop(document.body, dropped(png()))).toBe(true)
      expect(createImageBitmap).toHaveBeenCalledTimes(1)
    })

    it('says what helps when no barcode is found, and keeps the typed fallback', async () => {
      pictureReader(async () => [])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      expect(await screen.findByText(/No barcode was found in this picture/)).toHaveTextContent(
        /sharper, closer picture with the whole barcode visible, or type the digits below/,
      )
      expect(sizes).toHaveLength(3) // as it is, enlarged and turned
      expect(onDetected).not.toHaveBeenCalled()
      expect(close).toHaveBeenCalledTimes(1)

      await userEvent.type(screen.getByLabelText('Type the barcode'), '5449000000996{Enter}')
      expect(onDetected).toHaveBeenCalledExactlyOnceWith('5449000000996')
      expect(screen.queryByText(/No barcode was found/)).not.toBeInTheDocument()
    })

    it('says so when the code in the picture is not a product barcode', async () => {
      pictureReader(
        async () => [],
        async () => [{ rawValue: 'https://example.com/p/1', format: 'qr_code' }],
      )
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      expect(await screen.findByText(/The code in this picture is not a product barcode/)).toBeInTheDocument()
      expect(onDetected).not.toHaveBeenCalled()
    })

    it('turns away a file that is not a picture', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      // The picker only suggests pictures: "All files" is one click away.
      const user = userEvent.setup({ applyAccept: false })
      await user.upload(fileInput(), new File(['5449000000996'], 'barcode.txt', { type: 'text/plain' }))
      expect(await screen.findByText(/That is not a picture/)).toBeInTheDocument()
      expect(createImageBitmap).not.toHaveBeenCalled()
      expect(onDetected).not.toHaveBeenCalled()
    })

    it('says so when the picture cannot be opened', async () => {
      vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new DOMException('broken', 'InvalidStateError')))
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      expect(await screen.findByText(/This picture could not be opened/)).toBeInTheDocument()
      expect(onDetected).not.toHaveBeenCalled()
    })

    it('says so when the barcode reader fails', async () => {
      pictureReader(() => Promise.reject(new DOMException('Barcode detection service unavailable.', 'NotSupportedError')))
      render(<Scanner onDetected={vi.fn()} />)

      await userEvent.upload(fileInput(), png())
      expect(await screen.findByText(/The barcode reader could not be started/)).toBeInTheDocument()
      expect(close).toHaveBeenCalledTimes(1)
    })

    it('does not read a picture while a lookup is running', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} paused />)
      const onScanner = screen.getByLabelText('Type the barcode')

      expect(screen.getByRole('button', { name: 'Choose a picture' })).toBeDisabled()
      await userEvent.upload(fileInput(), png())
      fireEvent.paste(document.body, { clipboardData: { files: [png()] } })
      expect(fireEvent.dragOver(onScanner, dropped(png()))).toBe(false) // still not handed to the browser
      fireEvent.drop(onScanner, dropped(png()))
      // Beside the scanner too: not opened by the browser, and not read.
      expect(fireEvent.drop(document.body, dropped(png()))).toBe(false)
      await wait(50)

      expect(createImageBitmap).not.toHaveBeenCalled()
      expect(onDetected).not.toHaveBeenCalled()
      expect(screen.queryByText('Reading the picture…')).not.toBeInTheDocument()
    })

    it('reads a picture after a failed lookup, next to Scan again', async () => {
      fakeCamera(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} paused onScanAgain={vi.fn()} />)

      expect(screen.getByRole('button', { name: 'Scan again' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Choose a picture' })).toBeEnabled()
      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(onDetected).toHaveBeenCalledTimes(1)
    })

    it('reports nothing when it leaves the screen while a picture is being read', async () => {
      const reading = deferred<Code[]>()
      pictureReader(() => reading.promise)
      const onDetected = vi.fn()
      const { unmount } = render(<Scanner onDetected={onDetected} />)
      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(sizes).toHaveLength(1))

      unmount()
      reading.resolve([COLA])
      await waitFor(() => expect(close).toHaveBeenCalledTimes(1)) // the read has wound up
      await wait(20)
      expect(onDetected).not.toHaveBeenCalled()
      expect(sizes).toHaveLength(1)
    })

    it('reads the same file again when it is chosen twice in a row', async () => {
      pictureReader(async () => [COLA])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)
      const file = png()

      await userEvent.upload(fileInput(), file)
      await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(1))
      // Emptied, or a browser would see no change the second time and stay silent.
      expect(fileInput().value).toBe('')
      expect(fileInput().files).toHaveLength(0)

      await userEvent.upload(fileInput(), file)
      await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(2))
      expect(createImageBitmap).toHaveBeenCalledTimes(2)
    })

    it('scales a 12 megapixel photo down before reading it, and reads it in full only when that finds nothing', async () => {
      pictureOf(4032, 3024)
      const answers: Code[][] = [[], [COLA]]
      pictureReader(async () => answers.shift() ?? [])
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(sizes).toEqual([
        [1600, 1200],
        [4032, 3024],
      ])
      expect(close).toHaveBeenCalledTimes(1)
    })

    it('reads the newest picture when another is chosen before the first is done', async () => {
      const first = deferred<Code[]>()
      const read = vi.fn<() => Promise<Code[]>>().mockReturnValueOnce(first.promise).mockResolvedValue([NUTELLA])
      pictureReader(read)
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('3017620422003'))

      first.resolve([COLA])
      await wait(20)
      expect(onDetected).toHaveBeenCalledTimes(1)
    })

    it('drops a picture that is still being read when a typed code is looked up', async () => {
      const reading = deferred<Code[]>()
      pictureReader(() => reading.promise)
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)

      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(sizes).toHaveLength(1))
      await userEvent.type(screen.getByLabelText('Type the barcode'), '12345678{Enter}')
      expect(onDetected).toHaveBeenCalledExactlyOnceWith('12345678')
      expect(screen.queryByText('Reading the picture…')).not.toBeInTheDocument()

      reading.resolve([COLA])
      await wait(20)
      expect(onDetected).toHaveBeenCalledTimes(1)
    })

    it('stops the camera when a picture is read while it is scanning', async () => {
      const detect = vi.fn(async (source: unknown) => (source instanceof HTMLVideoElement ? [] : [COLA]))
      const { track } = fakeCamera(detect)
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)
      expect(await screen.findByText('Point the camera at the barcode')).toBeInTheDocument()

      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('5449000000996'))
      expect(track.stop).toHaveBeenCalled()

      const frames = detect.mock.calls.length
      await wait(2 * SCAN_INTERVAL_MS)
      expect(detect).toHaveBeenCalledTimes(frames)
      expect(onDetected).toHaveBeenCalledTimes(1)
    })

    it('reports once when the camera reads a code while a picture is still being read', async () => {
      const reading = deferred<Code[]>()
      let inView: Code[] = []
      const picture = vi.fn(() => reading.promise)
      fakeCamera(async (source) => (source instanceof HTMLVideoElement ? inView : picture()))
      const onDetected = vi.fn()
      render(<Scanner onDetected={onDetected} />)
      expect(await screen.findByText('Point the camera at the barcode')).toBeInTheDocument()

      await userEvent.upload(fileInput(), png())
      await waitFor(() => expect(picture).toHaveBeenCalled())
      inView = [NUTELLA]
      await waitFor(() => expect(onDetected).toHaveBeenCalledWith('3017620422003'))
      expect(screen.queryByText('Reading the picture…')).not.toBeInTheDocument()

      reading.resolve([COLA])
      await wait(20)
      expect(onDetected).toHaveBeenCalledTimes(1)
    })
  })
})
