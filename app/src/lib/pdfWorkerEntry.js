// Worker entry for pdf.js, bundled by Vite's `?worker` (see PdfViewer.jsx).
// Order matters: the polyfills must run before pdf.js's worker code is evaluated.
import './pdfPolyfills.js'
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'
