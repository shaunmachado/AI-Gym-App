import { BARCODE_FORMATS, type Detector, createDetector, isBarcode } from './detector'

export type PictureProblem = 'not-image' | 'unreadable' | 'no-barcode' | 'not-product' | 'reader'
export type PictureResult = { barcode: string } | { problem: PictureProblem }

/** Longest side, in pixels, of what the reader is given first. A phone photo is 12 megapixels or more:
 * far more than most barcodes need, and the smaller the picture the sooner the page answers again. */
const NORMAL_SIDE = 1600
/** The most the reader is ever given: a 12 megapixel photo in full, and within what a phone's canvas can hold. */
const LARGE_SIDE = 4096
/** A picture that is not big is tried again this many times larger: bars barely a pixel wide read better enlarged. */
const ENLARGE = 3

interface Picture {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

/** Decode the file into something a canvas can draw, or null when the browser cannot open it as a picture. */
async function openPicture(file: Blob): Promise<Picture | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() }
    } catch {
      // Not everything the browser can show becomes a bitmap (an SVG does not): try it as an <img>.
    }
  }
  let url = ''
  const release = () => URL.revokeObjectURL(url)
  try {
    url = URL.createObjectURL(file)
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth && image.naturalHeight) {
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, release }
    }
  } catch {
    // Not a picture this browser can open.
  }
  if (url) release()
  return null
}

/** The picture `side` pixels long and turned by `turn` degrees, on white: the reader ignores
 * transparency, so a see-through background would be as black as the bars. */
function draw(picture: Picture, side: number, turn: number): HTMLCanvasElement {
  const scale = side / Math.max(picture.width, picture.height)
  const width = Math.max(1, Math.round(picture.width * scale))
  const height = Math.max(1, Math.round(picture.height * scale))
  const radians = (turn * Math.PI) / 180
  const sin = Math.abs(Math.sin(radians))
  const cos = Math.abs(Math.cos(radians))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * cos + height * sin)
  canvas.height = Math.ceil(width * sin + height * cos)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No canvas to draw the picture on')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(radians)
  context.drawImage(picture.source, -width / 2, -height / 2, width, height)
  return canvas
}

/** Each try keeps the main thread busy, so let the page paint and answer taps in between. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve))

async function detectIn(picture: Picture, side: number, turn: number, detector: Detector) {
  await breathe()
  const canvas = draw(picture, side, turn)
  try {
    return await detector.detect(canvas)
  } finally {
    canvas.width = canvas.height = 0 // hands the pixels back at once; phones keep little canvas memory
  }
}

const isProductCode = (code: { rawValue: string; format?: string }) =>
  isBarcode(code.rawValue) && (code.format === undefined || BARCODE_FORMATS.includes(code.format))

/** Read a product barcode out of a picture file, on the device. Resolves to null when `signal`
 * is aborted first: the caller has moved on and nothing should be reported. */
export async function readPictureBarcode(file: Blob, signal: AbortSignal): Promise<PictureResult | null> {
  if (file.type && !file.type.startsWith('image/')) return { problem: 'not-image' }
  const picture = await openPicture(file)
  if (!picture) return { problem: 'unreadable' }
  try {
    const longSide = Math.max(picture.width, picture.height)
    const normal = Math.min(longSide, NORMAL_SIDE)
    // Scaled down first. Then the other size: all the detail of a big photo, for a barcode that is small
    // in the frame, or a small picture enlarged. Then turned: the reader follows straight lines across
    // the bars, upright and sideways, so on its own it misses a barcode lying at an angle in between.
    const tries = [
      { side: normal, turn: 0 },
      { side: Math.min(longSide > NORMAL_SIDE ? longSide : longSide * ENLARGE, LARGE_SIDE), turn: 0 },
      { side: normal, turn: 45 },
    ]

    const detector = await createDetector()
    for (const { side, turn } of tries) {
      if (signal.aborted) return null
      const code = (await detectIn(picture, side, turn, detector)).find(isProductCode)
      if (code) return signal.aborted ? null : { barcode: code.rawValue }
    }
    if (signal.aborted) return null
    const others = await detectIn(picture, normal, 0, await createDetector('any'))
    if (signal.aborted) return null
    const code = others.find((other) => other.format !== undefined && isProductCode(other))
    if (code) return { barcode: code.rawValue }
    return { problem: others.length ? 'not-product' : 'no-barcode' }
  } catch {
    return signal.aborted ? null : { problem: 'reader' }
  } finally {
    picture.release()
  }
}
