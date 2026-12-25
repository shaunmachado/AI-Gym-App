import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readPictureBarcode } from './pictureScan'

const detectors = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('./detector', async (original) => ({
  ...(await original<typeof import('./detector')>()),
  createDetector: detectors.create,
}))

type Code = { rawValue: string; format?: string }

const COLA = { rawValue: '5449000000996', format: 'ean_13' }
const png = () => new File(['bars'], 'barcode.png', { type: 'image/png' })
const live = () => new AbortController().signal

describe('readPictureBarcode', () => {
  const context = { fillRect: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn(), fillStyle: '', imageSmoothingQuality: '' }
  /** The size of every canvas the product reader was given. A canvas is emptied after its try, so it is noted on the way in. */
  let tries: [number, number][]
  let close: ReturnType<typeof vi.fn>

  /** A picture file that opens as a bitmap of this size. */
  function pictureOf(width: number, height: number) {
    close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width, height, close }))
  }

  /** The product reader answers each try in turn (nothing once the answers run out); `others` is what the any-code reader sees. */
  function readers(answers: Code[][], others: Code[] = []) {
    const products = vi.fn(async (canvas: HTMLCanvasElement) => {
      tries.push([canvas.width, canvas.height])
      return answers.shift() ?? []
    })
    const any = vi.fn().mockResolvedValue(others)
    detectors.create.mockImplementation(async (reads?: string) => ({ detect: reads === 'any' ? any : products }))
    return { products, any }
  }

  beforeEach(() => {
    tries = []
    detectors.create.mockReset()
    Object.values(context).forEach((member) => typeof member === 'function' && member.mockClear())
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    pictureOf(800, 600)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the code at the first try, on a white background, and lets the bitmap go', async () => {
    const { products, any } = readers([[COLA]])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ barcode: '5449000000996' })

    expect(tries).toEqual([[800, 600]])
    expect(products).toHaveBeenCalledTimes(1)
    expect(any).not.toHaveBeenCalled()
    expect(context.fillStyle).toBe('#fff')
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 800, 600)
    expect(context.fillRect.mock.invocationCallOrder[0]).toBeLessThan(context.drawImage.mock.invocationCallOrder[0])
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('scales a 12 megapixel photo down first, then reads all of it for a barcode that is small in the frame', async () => {
    pictureOf(4032, 3024)
    readers([[], [COLA]])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ barcode: '5449000000996' })
    expect(tries).toEqual([
      [1600, 1200],
      [4032, 3024],
    ])
  })

  it('never gives the reader more than 4096 pixels a side, however big the photo', async () => {
    pictureOf(6048, 8064)
    readers([[], [COLA]])
    await readPictureBarcode(png(), live())
    expect(tries).toEqual([
      [1200, 1600],
      [3072, 4096],
    ])
  })

  it('tries a small picture again three times larger', async () => {
    pictureOf(143, 77)
    readers([[], [COLA]])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ barcode: '5449000000996' })
    expect(tries).toEqual([
      [143, 77],
      [429, 231],
    ])
  })

  it('turns the picture by 45 degrees for a barcode lying at an angle', async () => {
    readers([[], [], [COLA]])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ barcode: '5449000000996' })

    // 800 by 600 turned by 45 degrees fits in a square of (800 + 600) / √2 pixels.
    expect(tries[2]).toEqual([990, 990])
    expect(context.rotate).toHaveBeenLastCalledWith(expect.closeTo(Math.PI / 4))
    expect(context.drawImage).toHaveBeenLastCalledWith(expect.anything(), -400, -300, 800, 600)
  })

  it('reports no barcode after every try, and only then looks for other kinds of code', async () => {
    const { products, any } = readers([])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ problem: 'no-barcode' })
    expect(products).toHaveBeenCalledTimes(3)
    expect(any).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('says so when the picture shows a code that is not a product barcode', async () => {
    readers([], [{ rawValue: 'https://example.com/p/1', format: 'qr_code' }])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ problem: 'not-product' })
  })

  it('takes a product barcode that only the any-code reader made out', async () => {
    readers([], [{ rawValue: 'https://example.com/p/1', format: 'qr_code' }, COLA])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ barcode: '5449000000996' })
  })

  it('does not take digits from another kind of code for a product barcode', async () => {
    readers([[{ rawValue: '10012345678902', format: 'itf' }]], [{ rawValue: '10012345678902', format: 'itf' }])
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ problem: 'not-product' })
  })

  it('turns away a file that is not a picture without opening it', async () => {
    readers([[COLA]])
    const text = new File(['5449000000996'], 'barcode.txt', { type: 'text/plain' })
    await expect(readPictureBarcode(text, live())).resolves.toEqual({ problem: 'not-image' })
    expect(createImageBitmap).not.toHaveBeenCalled()
    expect(detectors.create).not.toHaveBeenCalled()
  })

  describe('when the file cannot be made into a bitmap', () => {
    const createObjectURL = vi.fn(() => 'blob:picture')
    const revokeObjectURL = vi.fn()
    const decode = vi.fn()

    beforeEach(() => {
      vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new DOMException('no decoder', 'InvalidStateError')))
      createObjectURL.mockClear()
      revokeObjectURL.mockClear()
      decode.mockReset()
      // jsdom has none of these.
      Object.assign(URL, { createObjectURL, revokeObjectURL })
      Object.assign(HTMLImageElement.prototype, { decode })
    })

    afterEach(() => {
      Reflect.deleteProperty(URL, 'createObjectURL')
      Reflect.deleteProperty(URL, 'revokeObjectURL')
      Reflect.deleteProperty(HTMLImageElement.prototype, 'decode')
    })

    it('opens it as an image element (an SVG), and lets the object URL go afterwards', async () => {
      decode.mockResolvedValue(undefined)
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(124)
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(90)
      readers([[], [COLA]])
      const svg = new File(['<svg/>'], 'barcode.svg', { type: 'image/svg+xml' })

      await expect(readPictureBarcode(svg, live())).resolves.toEqual({ barcode: '5449000000996' })
      expect(createObjectURL).toHaveBeenCalledWith(svg)
      expect(tries).toEqual([
        [124, 90],
        [372, 270],
      ])
      expect(context.drawImage.mock.calls[0][0]).toBeInstanceOf(HTMLImageElement)
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:picture')
    })

    it('reports a picture that cannot be opened, and still lets the object URL go', async () => {
      decode.mockRejectedValue(new DOMException('broken', 'EncodingError'))
      readers([[COLA]])
      await expect(readPictureBarcode(png(), live())).resolves.toEqual({ problem: 'unreadable' })
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:picture')
      expect(detectors.create).not.toHaveBeenCalled()
    })
  })

  it('reports the reader when it cannot load, and lets the bitmap go', async () => {
    detectors.create.mockRejectedValue(new Error('wasm did not load'))
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ problem: 'reader' })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('reports the reader when it fails on the picture', async () => {
    detectors.create.mockResolvedValue({ detect: vi.fn().mockRejectedValue(new DOMException('unavailable', 'NotSupportedError')) })
    await expect(readPictureBarcode(png(), live())).resolves.toEqual({ problem: 'reader' })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('stops between tries and reports nothing once it is aborted', async () => {
    const abort = new AbortController()
    const { products } = readers([])
    products.mockImplementationOnce(async () => {
      abort.abort()
      return []
    })
    await expect(readPictureBarcode(png(), abort.signal)).resolves.toBeNull()
    expect(products).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('reports nothing for a code that is read after it was aborted', async () => {
    const abort = new AbortController()
    const { products } = readers([])
    products.mockImplementationOnce(async () => {
      abort.abort()
      return [COLA]
    })
    await expect(readPictureBarcode(png(), abort.signal)).resolves.toBeNull()
  })
})
