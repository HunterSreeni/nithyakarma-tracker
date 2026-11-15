# Physical device tests (human in the loop)

Appium 3.9.0 + UiAutomator2 driver 8.7.3 (the 9.x line needs Appium 4 beta and
Node 24.15+) + WebdriverIO 10.2.0, driving the **real Play build** on a phone over
USB. Own `package.json`, so the app's lockfile is untouched.

## Setup (once)

```
cd app/e2e/device
npm install
```

Needs `D:\AndroidSDK` (platform-tools, build-tools) and JDK 21 at
`C:\Program Files\Java\jdk-21`; override with `ANDROID_HOME` / `JAVA_HOME`.
Check with `APPIUM_HOME=. npx appium driver doctor uiautomator2` (0 required fixes).

On the phone: Developer options -> USB debugging on, connect with a data cable,
allow the computer.

## Run

| Command | What it does |
|---|---|
| `npm run info` | Read-only device profile: Android, Android Go, WebView provider + version, Play services, installed app version |
| `npm run smoke` | **Read-only**: cold start, every tab, a Devi Mahatmyam and a Bala Kandam PDF, share sheet open+cancel, offline/online (only when mobile data is off) |
| `npm run full` | Smoke + data-changing steps (mark one practice). Refuses unless the signed-in account is exactly `E2E_EMAIL` (default `e2e@nithyakarma.test`) |

When the app is signed out the run waits (up to 10 min) for the human to sign in
on the phone. It never types passwords, never taps "Continue with Google", never
taps ads (the human closes an interstitial), and has a never-tap list (delete,
sign out, test notification, ads). Wi-Fi is restored to its starting state on any
exit, including Ctrl+C.

Evidence goes to `reports/<timestamp>/` (git-ignored, it can show account
details): `REPORT.md`, a screenshot per step, `device-info.txt`,
`logcat-before-run.txt` (whatever the phone logged before the run, kept so an
earlier update or sign-out can still be investigated), crash/JS-error
lines from logcat, app memory (PSS) and timings.

## Sideload test builds (before Play internal testing)

Never sideload over a Play / Google-signed install (Play's integrity check then
blocks the app). Instead:

1. Uninstall the Play version from the test phone.
2. Build a local debug APK with full logging (`CAP_DEBUG_LOGS=1` - logs tokens, so
   only for this phone): `npm run build`, `CAP_DEBUG_LOGS=1 npx cap sync android`,
   then `android/gradlew assembleDebug` with `JAVA_HOME` = JDK 21 and
   `android/local.properties` = `sdk.dir=D:/AndroidSDK`; copy
   `~/.secrets/nithyakarma/google-services.json` to `android/app/` (both git-ignored).
3. `adb install` it, sign in by hand. For an update test, build again (the
   versionCode is time-based) and `adb install -r` over it: same debug key, data kept.
4. Logs: `adb logcat -v time | grep Capacitor`; WebView inspection via
   `chrome://inspect` on the laptop.

Verified 2026-11-15: an in-place debug update 235932037 -> 235932040 kept the
signed-in session (screen, server session and logs agree).

## Old-WebView testing (emulator) and Turnstile

`D:\AndroidSDK` has an Android 11 image whose stock WebView is Chrome 83 (AVD
`nk_old_webview_api30`). There Cloudflare Turnstile crashes (`300031`), so the sign-in
button stays at "Verifying..." (open question: does this also hit real old-WebView
phones?). Do NOT remove the Turnstile site key for local builds: Supabase verifies the
captcha token server-side, so a key-less build cannot sign in, and switching captcha
off in Supabase would switch it off for production too. For local testing, bypass it
by copying a session instead: sign in on a phone where Turnstile works (debug build),
read the `sb-<ref>-auth-token` localStorage entry over WebView DevTools
(`adb forward ... localabstract:webview_devtools_remote_<pid>`), write it into the
emulator app's localStorage the same way, reload. Test account only; sign the emulator
out afterwards with a LOCAL sign-out.

## Gotchas found on the Redmi Go (Android 8.1 Go, WebView = Chrome 138)

- WebView content is visible to UiAutomator as accessibility nodes, but CSS
  `text-transform` is applied: the nav reads `TODAY`, card titles `DEVI MAHATMYAM`.
  Labels are matched as written and upper-cased.
- Each control appears twice (clickable container + inner text); the clickable one
  is preferred.
- The WebView exposes off-screen nodes too (the script sets
  `allowInvisibleElements`). A tap on an off-screen element lands on whatever is
  under those coordinates, so every tap first drags the element fully into the
  visible band; the fixed bottom nav only has to be on screen.
- Scroll with slow drags that pause before release; flings skip past content.
- In Git Bash, prefix adb commands that use device paths with `MSYS_NO_PATHCONV=1`.
