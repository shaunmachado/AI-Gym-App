import { beforeEach, describe, expect, it, vi } from 'vitest'

const zxing = vi.hoisted(() => ({ prepareZXingModule: vi.fn(), constructed: vi.fn() }))

vi.mock('barcode-detector/ponyfill', () => ({
  prepareZXingModule: zxing.prepareZXingModule,
  BarcodeDetector: class {
    constructor(options: unknown) {
      zxing.constructed(options)
    }
  },
}))

// jsdom has no BarcodeDetector, so createDetector takes the zxing-wasm ponyfill path.
describe('createDetector without a native BarcodeDetector', () => {
  beforeEach(() => {
    vi.resetModules() // a fresh detector module, so nothing is remembered from the test before
    zxing.prepareZXingModule.mockReset().mockResolvedValue({})
    zxing.constructed.mockReset()
  })

  it('loads the bundled wasm and builds the ponyfill once, however many scanners open', async () => {
    const { createDetector } = await import('./detector')
    const first = await createDetector()
    expect(await createDetector()).toBe(first)
    expect(zxing.prepareZXingModule).toHaveBeenCalledTimes(1)
    expect(zxing.constructed).toHaveBeenCalledTimes(1)

    const { overrides, fireImmediately } = zxing.prepareZXingModule.mock.calls[0][0]
    expect(fireImmediately).toBe(true)
    expect(overrides.locateFile('zxing_reader.wasm', 'https://cdn.example/')).toMatch(/^\/.*zxing_reader.*\.wasm$/)
    expect(overrides.locateFile('other.js', '/assets/')).toBe('/assets/other.js')
  })

  it('tries again on the next scanner after the wasm failed to load', async () => {
    zxing.prepareZXingModule.mockRejectedValueOnce(new Error('wasm did not load'))
    const { createDetector } = await import('./detector')
    await expect(createDetector()).rejects.toThrow('wasm did not load')
    await expect(createDetector()).resolves.toBeDefined()
    expect(zxing.prepareZXingModule).toHaveBeenCalledTimes(2)
    expect(zxing.constructed).toHaveBeenCalledTimes(1)
  })
})
