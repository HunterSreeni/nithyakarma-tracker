// Capacitor "copy:after" hook - runs automatically after `cap copy`/`cap sync`.
// The Cloudflare Web Analytics beacon in index.html is meant for the real web
// app (app.nithyakarma.org); inside the bundled Android/iOS WebView it would still
// fire, but under a meaningless local hostname, polluting the web dashboard.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const paths = [
  'android/app/src/main/assets/public/index.html',
  'ios/App/App/public/index.html',
]
for (const path of paths) {
  if (!existsSync(path)) continue
  const html = readFileSync(path, 'utf8')
  const stripped = html.replace(
    /\s*<!-- Cloudflare Web Analytics -->[\s\S]*?<!-- End Cloudflare Web Analytics -->\n?/,
    '\n'
  )
  writeFileSync(path, stripped)
}
