import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const zxing = vi.hoisted(() => ({ prepareZXingModule: vi.fn(), constructed: vi.fn() }))

vi.mock('barcode-detector/ponyfill', () => ({
  prepareZXingModule: zxing.prepareZXingModule,
  BarcodeDetector: class {
    constructor(options: unknown) {
      zxing.constructed(options)
    }
  },
}))

const PRODUCT_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

beforeEach(() => {
  vi.resetModules() // a fresh detector module, so nothing is remembered from the test before
  zxing.prepareZXingModule.mockReset().mockResolvedValue({})
  zxing.constructed.mockReset()
})

// jsdom has no BarcodeDetector, so createDetector takes the zxing-wasm ponyfill path.
describe('createDetector without a native BarcodeDetector', () => {
  it('loads the bundled wasm and builds the ponyfill once, however many scanners open', async () => {
    const { createDetector } = await import('./detector')
    const first = await createDetector()
    expect(await createDetector()).toBe(first)
    expect(zxing.prepareZXingModule).toHaveBeenCalledTimes(1)
    expect(zxing.constructed).toHaveBeenCalledTimes(2)
    expect(zxing.constructed).toHaveBeenCalledWith({ formats: PRODUCT_FORMATS })

    const { overrides, fireImmediately } = zxing.prepareZXingModule.mock.calls[0][0]
    expect(fireImmediately).toBe(true)
    expect(overrides.locateFile('zxing_reader.wasm', 'https://cdn.example/')).toMatch(/^\/.*zxing_reader.*\.wasm$/)
    expect(overrides.locateFile('other.js', '/assets/')).toBe('/assets/other.js')
  })

  it('has a second reader for every kind of code, from the same wasm', async () => {
    const { createDetector } = await import('./detector')
    const products = await createDetector()
    const any = await createDetector('any')
    expect(any).not.toBe(products)
    expect(await createDetector('any')).toBe(any)
    expect(zxing.prepareZXingModule).toHaveBeenCalledTimes(1)
    expect(zxing.constructed.mock.calls).toEqual([[{ formats: PRODUCT_FORMATS }], [undefined]])
  })

  it('tries again on the next scanner after the wasm failed to load', async () => {
    zxing.prepareZXingModule.mockRejectedValueOnce(new Error('wasm did not load'))
    const { createDetector } = await import('./detector')
    await expect(createDetector()).rejects.toThrow('wasm did not load')
    await expect(createDetector()).resolves.toBeDefined()
    expect(zxing.prepareZXingModule).toHaveBeenCalledTimes(2)
    expect(zxing.constructed).toHaveBeenCalledTimes(2)
  })
})

describe('createDetector with a native BarcodeDetector', () => {
  const constructed = vi.fn()

  function nativeSupporting(formats: string[]) {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        static getSupportedFormats = async () => formats
        constructor(options?: unknown) {
          constructed(options)
        }
      },
    )
  }

  beforeEach(() => {
    constructed.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the product formats the browser supports, or every kind of code when asked', async () => {
    nativeSupporting(['qr_code', 'ean_13', 'upc_a'])
    const { createDetector } = await import('./detector')
    await createDetector()
    await createDetector('any')
    expect(constructed.mock.calls).toEqual([[{ formats: ['ean_13', 'upc_a'] }], [undefined]])
    expect(zxing.prepareZXingModule).not.toHaveBeenCalled()
  })

  it('uses the ponyfill for both readers when the browser reads no product format', async () => {
    nativeSupporting(['qr_code'])
    const { createDetector } = await import('./detector')
    await createDetector()
    await createDetector('any')
    expect(constructed).not.toHaveBeenCalled()
    expect(zxing.prepareZXingModule).toHaveBeenCalledTimes(1)
  })
})
