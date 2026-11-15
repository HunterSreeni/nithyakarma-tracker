import { useEffect, useRef, useState } from 'react'
import ErrorBanner from './ErrorBanner'
import { track } from '../utils/analytics'

export const WEBVIEW_STORE_URL = 'https://play.google.com/store/apps/details?id=com.google.android.webview'

// AI-DEV NOTE: old Android WebViews (Sentry, 2026-11-15: WebView 90).
// - Syntax: the app is built for chrome90 and the worker comes in through Vite's
//   `?worker`, so both are down-levelled (a `?url` worker was copied untouched).
// - Runtime APIs: pdf.js's LEGACY build (bundles core-js) plus lib/pdfPolyfills.js
//   (`.at()`), loaded before pdf.js on the main thread and in the worker entry.
// - Safety net: if the engine still cannot run pdf.js (a SyntaxError/TypeError, or
//   the worker itself dying, which otherwise leaves the page spinning forever), the
//   reader offers "update Android System WebView" and "open in a PDF app" instead.
let pdfjsPromise = null
let workerFailure = null
export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../lib/pdfPolyfills.js').then(() => Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('../lib/pdfWorkerEntry.js?worker'),
    ])).then(([lib, { default: PdfWorker }]) => {
      const worker = new PdfWorker()
      workerFailure = new Promise((_, reject) => {
        worker.addEventListener('error', (e) => {
          const err = new Error(e?.message || 'pdf.js worker failed')
          err.name = 'PdfEngineError'
          reject(err)
        })
      })
      workerFailure.catch(() => {}) // observed via whenWorkerFails(); avoid unhandled rejection
      lib.GlobalWorkerOptions.workerPort = worker
      return lib
    }).catch((err) => {
      pdfjsPromise = null
      throw err
    })
  }
  return pdfjsPromise
}

const whenWorkerFails = () => workerFailure ?? new Promise(() => {})

export const isOldEngineError = err =>
  err instanceof SyntaxError || err?.name === 'SyntaxError' || err?.name === 'PdfEngineError' ||
  ((err instanceof TypeError || err?.name === 'TypeError') && /is not a function|is not defined/.test(err?.message || ''))

export const webviewMajor = (ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') => {
  const m = ua.match(/Chrome\/(\d+)/)
  return m ? Number(m[1]) : null
}

let reportedUnsupported = false

// Android's WebView (what this app runs in via Capacitor) has no built-in PDF
// plugin, unlike desktop Chrome - an <iframe src="....pdf"> just renders
// blank there. pdf.js draws pages onto <canvas> in pure JS instead, which
// works identically everywhere (desktop, mobile browsers, WebViews).
// Renders every page stacked in one scrolling column, matching how a sarga
// PDF reads top to bottom - no toolbar/thumbnail chrome, this is a reader,
// not a general-purpose PDF viewer.
//
// Pinned to pdfjs-dist 4.x, not the current 6.x: 6.x moved JBIG2/OpenJPEG
// image decoding to WASM (needing an explicit wasmUrl) and started calling
// brand-new JS engine methods unconditionally (Uint8Array.prototype.toHex,
// Map.prototype.getOrInsertComputed, ...) for basic document parsing, not
// just decoding. Confirmed missing on a real Android emulator's WebView
// despite it self-reporting as Chromium 133 - every PDF failed to load, not
// just scanned ones. 4.x's decoders are pure JS with no such dependency.
export default function PdfViewer({ src, title }) {
  const containerRef = useRef(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [outdated, setOutdated] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    setOutdated(false)
    const container = containerRef.current
    if (container) container.replaceChildren()

    loadPdfjs().then(lib => Promise.race([lib.getDocument({ url: src }).promise, whenWorkerFails()])).then(async (pdf) => {
      const width = container?.clientWidth || 360
      for (let i = 1; i <= pdf.numPages; i++) {
        if (cancelled) return
        const page = await pdf.getPage(i)
        const scale = width / page.getViewport({ scale: 1 }).width
        const viewport = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.className = 'pdf-page-canvas'
        canvas.width = viewport.width
        canvas.height = viewport.height
        container?.appendChild(canvas)
        await Promise.race([page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise, whenWorkerFails()])
        if (i === 1 && !cancelled) setLoading(false)
      }
    }).catch((err) => {
      if (cancelled) return
      setLoading(false)
      if (isOldEngineError(err)) {
        setOutdated(true)
        if (!reportedUnsupported) {
          reportedUnsupported = true
          track('pdf_reader_unsupported', { webview_major: webviewMajor() })
        }
      } else setError('Could not load this page.')
      console.error('PDF render failed', err)
    })

    return () => { cancelled = true }
  }, [src])

  return (
    <div className="pdf-viewer">
      {loading && <div className="spinner-wrap">Loading...</div>}
      <ErrorBanner message={error} />
      {outdated && (
        <div className="auth-error" role="alert">
          This reader needs a newer version of Android System WebView.{' '}
          <a href={WEBVIEW_STORE_URL} target="_blank" rel="noopener noreferrer">Update it on Google Play</a>
          , then reopen this page. Or{' '}
          <a href={src} target="_blank" rel="noopener noreferrer">open this text in a PDF app</a>.
        </div>
      )}
      <div className="pdf-page-list" ref={containerRef} aria-label={title} />
    </div>
  )
}
