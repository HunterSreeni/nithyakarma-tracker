// pdfPolyfills: `.at()` for engines older than Chrome 92 (old Android WebViews).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'

const TypedArrayProto = Object.getPrototypeOf(Int8Array).prototype
const natives = {}
let added

beforeAll(async () => {
  // Simulate WebView 90: remove the native implementations, then install ours.
  for (const [name, proto] of [['Array', Array.prototype], ['String', String.prototype], ['TypedArray', TypedArrayProto]]) {
    natives[name] = Object.getOwnPropertyDescriptor(proto, 'at')
    delete proto.at
  }
  const mod = await import('../pdfPolyfills.js')
  added = mod.installPdfPolyfills
})

afterAll(() => {
  Object.defineProperty(Array.prototype, 'at', natives.Array)
  Object.defineProperty(String.prototype, 'at', natives.String)
  Object.defineProperty(TypedArrayProto, 'at', natives.TypedArray)
})

describe('pdfPolyfills', () => {
  it('adds .at() to arrays, strings and typed arrays when missing', () => {
    expect(typeof Array.prototype.at).toBe('function')
    expect(typeof String.prototype.at).toBe('function')
    expect(typeof Uint8Array.prototype.at).toBe('function')
  })

  it('follows the spec for positive, negative, fractional and out-of-range indexes', () => {
    const a = [10, 20, 30]
    expect(a.at(0)).toBe(10)
    expect(a.at(-1)).toBe(30)
    expect(a.at(-3)).toBe(10)
    expect(a.at(1.9)).toBe(20)
    expect(a.at('1')).toBe(20)
    expect(a.at(NaN)).toBe(10)
    expect(a.at(undefined)).toBe(10)
    expect(a.at(3)).toBeUndefined()
    expect(a.at(-4)).toBeUndefined()
    expect([].at(0)).toBeUndefined()
  })

  it('works on typed arrays and strings', () => {
    expect(new Uint8Array([1, 2, 3]).at(-1)).toBe(3)
    expect(new Float32Array([1.5]).at(0)).toBe(1.5)
    expect('abc'.at(-1)).toBe('c')
    expect('abc'.at(5)).toBeUndefined()
  })

  it('is not enumerable, so for-in over arrays is unaffected', () => {
    const keys = []
    for (const k in [1]) keys.push(k)
    expect(keys).toEqual(['0'])
  })

  it('never replaces a native implementation', () => {
    expect(added()).toEqual([])
  })
})
