import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readPictureBarcode } from './pictureScan'

// The real reader, nothing of it mocked: the wasm the app bundles, handed over as a data URL because nothing serves it here.
vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', async () => {
  // Node's own modules, typed here by hand: the app is not built against Node's types.
  const { createRequire } = await vi.importActual<{ createRequire(from: string): { resolve(id: string): string } }>('node:module')
  const { readFileSync } = await vi.importActual<{ readFileSync(path: string, encoding: 'base64'): string }>('node:fs')
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm')
  return { default: `data:application/wasm;base64,${readFileSync(wasm, 'base64')}` }
})

interface Pixels {
  width: number
  height: number
  data: Uint8ClampedArray
}

const LEFT_ODD = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const LEFT_EVEN = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
const RIGHT = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']
const FIRST_DIGIT = ['OOOOOO', 'OOEOEE', 'OOEEOE', 'OOEEEO', 'OEOOEE', 'OEEOOE', 'OEEEOO', 'OEOEOE', 'OEOEEO', 'OEEOEO']

/** The 95 modules of an EAN-13 barcode: '1' is a bar. */
function ean13(code: string) {
  const digits = [...code].map(Number)
  const left = digits.slice(1, 7).map((digit, i) => (FIRST_DIGIT[digits[0]][i] === 'O' ? LEFT_ODD : LEFT_EVEN)[digit])
  const right = digits.slice(7).map((digit) => RIGHT[digit])
  return `101${left.join('')}01010${right.join('')}101`
}

/** A white picture with the barcode in the middle, `module` pixels to a module and turned by `angle` degrees. */
function barcodePicture(code: string, width: number, height: number, module: number, angle = 0): Pixels {
  const modules = ean13(code)
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const barsWide = modules.length * module
  const barsHigh = barsWide / 2
  const reach = Math.ceil(Math.hypot(barsWide, barsHigh) / 2)
  const sin = Math.sin((angle * Math.PI) / 180)
  const cos = Math.cos((angle * Math.PI) / 180)
  for (let y = Math.max(0, Math.floor(height / 2) - reach); y < Math.min(height, height / 2 + reach); y++) {
    for (let x = Math.max(0, Math.floor(width / 2) - reach); x < Math.min(width, width / 2 + reach); x++) {
      const dx = x + 0.5 - width / 2
      const dy = y + 0.5 - height / 2
      const across = dx * cos + dy * sin + barsWide / 2
      const down = dy * cos - dx * sin + barsHigh / 2
      if (across < 0 || across >= barsWide || down < 0 || down >= barsHigh) continue
      if (modules[Math.floor(across / module)] === '1') data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  return { width, height, data }
}

/** Just enough of a 2D canvas for the picture to be drawn and read back: jsdom has none.
 * It copies the nearest pixel, which is cruder than a browser's smoothing. */
class Surface implements Pixels {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
  fillStyle = ''
  imageSmoothingQuality = ''
  // The transform [a, b, c, d, e, f] of the canvas API.
  private matrix = [1, 0, 0, 1, 0, 0]

  constructor(canvas: HTMLCanvasElement) {
    this.width = canvas.width
    this.height = canvas.height
    this.data = new Uint8ClampedArray(this.width * this.height * 4)
  }

  fillRect() {
    this.data.fill(255)
  }

  translate(x: number, y: number) {
    const [a, b, c, d, e, f] = this.matrix
    this.matrix = [a, b, c, d, e + a * x + c * y, f + b * x + d * y]
  }

  rotate(radians: number) {
    const [a, b, c, d, e, f] = this.matrix
    const sin = Math.sin(radians)
    const cos = Math.cos(radians)
    this.matrix = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f]
  }

  drawImage(source: Pixels, left: number, top: number, wide: number, high: number) {
    const [a, b, c, d, e, f] = this.matrix
    const det = a * d - b * c
    const from = new Uint32Array(source.data.buffer)
    const to = new Uint32Array(this.data.buffer)
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const dx = x + 0.5 - e
        const dy = y + 0.5 - f
        const fromX = Math.floor((((d * dx - c * dy) / det - left) * source.width) / wide)
        const fromY = Math.floor((((a * dy - b * dx) / det - top) * source.height) / high)
        if (fromX < 0 || fromX >= source.width || fromY < 0 || fromY >= source.height) continue
        to[y * this.width + x] = from[fromY * source.width + fromX]
      }
    }
  }

  getImageData(): Pixels {
    return this
  }
}

describe('reading a drawn barcode with the real reader', () => {
  let surfaces: Map<HTMLCanvasElement, Surface>

  /** Read `picture` as if it were the opened file. */
  function read(picture: Pixels) {
    vi.stubGlobal('createImageBitmap', async () => ({ ...picture, close: () => undefined }))
    return readPictureBarcode(new File(['bars'], 'barcode.png', { type: 'image/png' }), new AbortController().signal)
  }

  beforeEach(() => {
    surfaces = new Map()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      if (!surfaces.has(this)) surfaces.set(this, new Surface(this))
      return surfaces.get(this) as never
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads an upright EAN-13 at the first try', async () => {
    await expect(read(barcodePicture('5449000000996', 640, 480, 3))).resolves.toEqual({ barcode: '5449000000996' })
    expect(surfaces.size).toBe(1)
  })

  it('reads a barcode that is upside down', async () => {
    await expect(read(barcodePicture('3017620422003', 640, 480, 3, 180))).resolves.toEqual({ barcode: '3017620422003' })
    expect(surfaces.size).toBe(1)
  })

  it('reads a barcode lying at 45 degrees, at the turned try', async () => {
    await expect(read(barcodePicture('3017620422003', 640, 640, 3, 45))).resolves.toEqual({ barcode: '3017620422003' })
    expect(surfaces.size).toBe(3)
  })

  it('reads a barcode too small for the scaled-down try from the full-size photo', async () => {
    // Bars one pixel wide in a 2400 pixel photo are lost when it is scaled down to 1600.
    await expect(read(barcodePicture('5449000000996', 2400, 1800, 1))).resolves.toEqual({ barcode: '5449000000996' })
    expect(surfaces.size).toBe(2)
  })

  it('finds nothing in a blank picture', async () => {
    const blank = { width: 320, height: 240, data: new Uint8ClampedArray(320 * 240 * 4).fill(255) }
    await expect(read(blank)).resolves.toEqual({ problem: 'no-barcode' })
  })
})
