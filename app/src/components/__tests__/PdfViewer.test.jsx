import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ numPages: 2, rejectWith: null, track: null }))

// pdf.js LEGACY build (bundles core-js for older WebViews).
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => {
  const page = {
    getViewport: ({ scale = 1 } = {}) => ({ width: 100 * scale, height: 140 * scale }),
    render: () => ({ promise: Promise.resolve() }),
  }
  return {
    GlobalWorkerOptions: {},
    getDocument: () => ({
      promise: h.rejectWith
        ? Promise.reject(h.rejectWith)
        : Promise.resolve({ numPages: h.numPages, getPage: () => Promise.resolve(page) }),
    }),
  }
})

class FakeWorker {
  static created = 0
  static last = null
  constructor() { FakeWorker.created++; FakeWorker.last = this; this.listeners = {} }
  addEventListener(type, fn) { this.listeners[type] = fn }
  fail(message) { this.listeners.error?.({ message }) }
}
vi.mock('../../lib/pdfWorkerEntry.js?worker', () => ({ default: FakeWorker }))
vi.mock('../../utils/analytics', () => ({ track: (...a) => h.track(...a) }))

import PdfViewer, { isOldEngineError, webviewMajor, WEBVIEW_STORE_URL } from '../PdfViewer'
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'

beforeEach(() => { h.track = vi.fn() })

describe('PdfViewer', () => {
  it('renders one canvas per page and clears the loading state', async () => {
    h.numPages = 3
    h.rejectWith = null
    const { container } = render(<PdfViewer src="https://example.com/a.pdf" title="Sarga 1" />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(3))
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
  })

  it('shows an error banner when the PDF fails to load', async () => {
    h.numPages = 1
    h.rejectWith = new Error('network error')
    render(<PdfViewer src="https://example.com/bad.pdf" title="Sarga 1" />)
    await waitFor(() => expect(screen.getByText('Could not load this page.')).toBeInTheDocument())
    expect(h.track).not.toHaveBeenCalled()
  })

  it('re-renders from scratch when the src changes', async () => {
    h.numPages = 2
    h.rejectWith = null
    const { container, rerender } = render(<PdfViewer src="https://example.com/a.pdf" title="Sarga 1" />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(2))

    h.numPages = 1
    rerender(<PdfViewer src="https://example.com/b.pdf" title="Sarga 2" />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(1))
  })

  it('hands pdf.js one bundled worker, shared across renders', async () => {
    h.numPages = 1
    h.rejectWith = null
    const { container, rerender } = render(<PdfViewer src="https://example.com/a.pdf" title="A" />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(1))
    rerender(<PdfViewer src="https://example.com/b.pdf" title="B" />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(1))
    expect(pdfjsLib.GlobalWorkerOptions.workerPort).toBeInstanceOf(FakeWorker)
    expect(FakeWorker.created).toBe(1)
  })

  it('offers WebView update and a PDF app when the engine cannot parse pdf.js', async () => {
    h.numPages = 1
    h.rejectWith = new SyntaxError("Unexpected token '{'")
    render(<PdfViewer src="https://example.com/c.pdf" title="C" />)
    await waitFor(() => expect(screen.getByRole('link', { name: 'Update it on Google Play' })).toHaveAttribute('href', WEBVIEW_STORE_URL))
    expect(screen.getByRole('link', { name: 'open this text in a PDF app' })).toHaveAttribute('href', 'https://example.com/c.pdf')
    expect(screen.queryByText('Could not load this page.')).not.toBeInTheDocument()
    // First unsupported-engine failure of the session is reported, with only the WebView major.
    expect(h.track).toHaveBeenCalledTimes(1)
    expect(h.track).toHaveBeenCalledWith('pdf_reader_unsupported', { webview_major: null }) // jsdom's user agent has no Chrome version
  })

  it('treats a missing engine API (TypeError "is not a function") the same way', async () => {
    h.numPages = 1
    h.rejectWith = new TypeError('t.at is not a function')
    render(<PdfViewer src="https://example.com/d.pdf" title="D" />)
    await waitFor(() => expect(screen.getByRole('link', { name: 'Update it on Google Play' })).toBeInTheDocument())
  })

  // Last: a dead worker stays dead for the rest of this module's lifetime.
  it('shows the fallback instead of spinning forever when the worker itself dies', async () => {
    h.numPages = 1
    h.rejectWith = null
    // getDocument never settles, like pdf.js waiting on a crashed worker.
    const pending = vi.spyOn(pdfjsLib, 'getDocument').mockReturnValue({ promise: new Promise(() => {}) })
    render(<PdfViewer src="https://example.com/e.pdf" title="E" />)
    await waitFor(() => expect(FakeWorker.last).not.toBeNull())
    FakeWorker.last.fail('Uncaught TypeError: t.at is not a function')
    await waitFor(() => expect(screen.getByRole('link', { name: 'open this text in a PDF app' })).toHaveAttribute('href', 'https://example.com/e.pdf'))
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    // Already reported earlier in this session: never sent twice.
    expect(h.track).not.toHaveBeenCalled()
    pending.mockRestore()
  })
})

describe('isOldEngineError', () => {
  it('recognises old-engine failures only', () => {
    expect(isOldEngineError(new SyntaxError('x'))).toBe(true)
    expect(isOldEngineError({ name: 'SyntaxError' })).toBe(true)
    expect(isOldEngineError({ name: 'PdfEngineError' })).toBe(true)
    expect(isOldEngineError(new TypeError('t.at is not a function'))).toBe(true)
    expect(isOldEngineError(new TypeError('structuredClone is not defined'))).toBe(true)
    expect(isOldEngineError(new TypeError('Failed to fetch'))).toBe(false)
    expect(isOldEngineError(new Error('network'))).toBe(false)
    expect(isOldEngineError(null)).toBe(false)
  })
})

describe('webviewMajor', () => {
  it('reads the Chrome major version from a WebView user agent', () => {
    expect(webviewMajor('Mozilla/5.0 (Linux; Android 11; OnePlus8Pro; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/90.0.4430.210 Mobile Safari/537.36')).toBe(90)
    expect(webviewMajor('Mozilla/5.0 (iPhone) AppleWebKit Safari')).toBeNull()
  })
})
