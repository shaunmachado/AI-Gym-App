// The BarcodeDetector API is not in TypeScript's DOM lib yet, so describe the part we use.
export interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}

interface DetectorClass {
  new (options?: { formats?: string[] }): Detector
  getSupportedFormats?: () => Promise<readonly string[]>
}

export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

/** Prefer the browser's own BarcodeDetector; otherwise load the zxing-wasm ponyfill on demand. */
export async function createDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector
  if (Native) {
    const supported = (await Native.getSupportedFormats?.().catch(() => [])) ?? BARCODE_FORMATS
    const formats = BARCODE_FORMATS.filter((f) => supported.includes(f))
    if (formats.length) return new Native({ formats })
  }
  return ponyfillDetector()
}

let ponyfill: Promise<Detector> | undefined

/** One ponyfill for the whole app: zxing drops its compiled wasm whenever it is configured again,
 * so a detector per scanner would fetch and compile it each time. A failed load is forgotten so the
 * next scanner tries again. */
function ponyfillDetector(): Promise<Detector> {
  ponyfill ??= loadPonyfill().catch((error: unknown) => {
    ponyfill = undefined
    throw error
  })
  return ponyfill
}

/** The .wasm is bundled with the app (not fetched from the package's default CDN), so it works offline. */
async function loadPonyfill(): Promise<Detector> {
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  // Awaited so a wasm that cannot load fails here, where it is retried, and not on every scanned frame.
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  })
  return new BarcodeDetector({ formats: BARCODE_FORMATS as never[] }) as unknown as Detector
}

export const isBarcode = (value: string) => /^\d{6,14}$/.test(value)

export type CameraProblem = 'insecure' | 'unsupported' | 'denied' | 'no-camera' | 'error'

/** Why the camera cannot be used before even asking, or null when it is worth trying. */
export function cameraProblem(): CameraProblem | null {
  if (typeof window !== 'undefined' && window.isSecureContext === false) return 'insecure'
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported'
  return null
}

const errorName = (error: unknown) => (error instanceof Error || error instanceof DOMException ? error.name : '')

/** The detector says it cannot work at all (the browser's barcode service is unavailable), not that one frame was unreadable. */
export const isDetectorUnavailable = (error: unknown) => errorName(error) === 'NotSupportedError'

export function problemFromError(error: unknown): CameraProblem {
  const name = errorName(error)
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'no-camera'
  return 'error'
}
