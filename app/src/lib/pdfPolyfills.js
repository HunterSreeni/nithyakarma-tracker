// AI-DEV NOTE: runtime polyfills pdf.js 4.10 needs on old Android WebViews.
// Sentry (2026-11-15): WebView 90 threw "t.at is not a function" inside the pdf.js
// worker. pdf.js's LEGACY build already bundles core-js for Promise.withResolvers,
// Promise.try, Set methods, typed-array toSorted/toReversed/with and ArrayBuffer
// transfer; a scan of 4.10's legacy pdf.mjs + pdf.worker.mjs (Nov 2026) found
// `.at()` (Chrome 92) as the only API newer than Chrome 90 it uses unguarded on the
// render path (AbortSignal.any is only in the editor/touch code we never load).
// Imported first by both the main-thread loader and the worker entry. Each
// definition is skipped when the engine already has it.

// Spec: RelativeIndexingMethod (Array/String/TypedArray.prototype.at).
function at(index) {
  const len = this.length >>> 0
  let k = Math.trunc(Number(index)) || 0
  if (k < 0) k += len
  if (k < 0 || k >= len) return undefined
  return this[k]
}

function stringAt(index) {
  return at.call(String(this), index)
}

const TypedArray = Object.getPrototypeOf(Int8Array)

export const POLYFILLED_TARGETS = [
  [Array.prototype, at],
  [String.prototype, stringAt],
  [TypedArray.prototype, at],
]

export function installPdfPolyfills() {
  const added = []
  for (const [proto, fn] of POLYFILLED_TARGETS) {
    if (typeof proto.at !== 'function') {
      Object.defineProperty(proto, 'at', { value: fn, writable: true, configurable: true, enumerable: false })
      added.push(proto === String.prototype ? 'String' : proto === Array.prototype ? 'Array' : 'TypedArray')
    }
  }
  return added
}

installPdfPolyfills()
