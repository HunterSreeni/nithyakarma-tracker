# 06 - Android

Capacitor 8.4.1 wraps the same React build that ships to the web. There is no separate
native UI - `dist/` is copied into the WebView.

## Configuration

`app/capacitor.config.ts`:

```ts
{
  appId: 'org.nithyakarma.app',
  appName: 'Nithyakarma',
  webDir: 'dist',
  loggingBehavior: 'none'
}
```

`loggingBehavior: 'none'` is a security setting, not a preference. Capacitor's default
(`'debug'`) echoes every plugin payload to logcat on a debuggable build, which included
the whole `appUrlOpen` OAuth callback - `access_token`, `refresh_token` and the Google
`provider_token` in cleartext. Anyone with adb on a test device could lift a live
session. Release builds were never affected. Set to `'none'` on 2026-07-19.

> **Renamed 2026-07-18** from `in.co.sreeniverse.nithyakarma`, before first publish -
> the last point at which this was possible. The `applicationId` becomes permanent the
> moment the app is published to Play; changing it afterwards means a brand-new listing
> with zero installs and zero reviews.
>
> ### ✅ Both external re-registrations completed 2026-07-19
>
> The rename broke two Google integrations until they were re-registered. Both are
> now done and verified on the emulator:
>
> 1. **Firebase / FCM.** A new Android app for `org.nithyakarma.app` was registered in
>    Firebase project `huntersreeni`
>    (`mobilesdk_app_id 1:751164509093:android:8c232c1b3f79ee1269764c`) and a fresh
>    `google-services.json` installed. Verified: a 142-char FCM token now lands in
>    `push_subscriptions` with `platform='android'`, and a test push was delivered
>    end to end. The old app entry was deleted from Firebase - harmless, since zero
>    Android subscriptions had ever existed under the old package.
> 2. **Google Cloud OAuth.** The old web client was deleted and replaced with
>    `751164509093-tceui5026bgpu51os77imh7io80qsgpo`, single authorized redirect URI
>    `https://fkrifejzhnhknkuyhjhp.supabase.co/auth/v1/callback`, and
>    `org.nithyakarma.app://auth-callback` added to the Supabase redirect allow-list.
>    Verified by a real Google sign-in on device.
>
> **No Android OAuth client or SHA-1 is required.** This app uses Supabase's
> browser-redirect flow (`useAuth.jsx` `NATIVE_OAUTH_REDIRECT`), not the native Google
> Sign-In SDK, so Google only ever authenticates against the **web** client and hands
> back to the custom scheme. An earlier version of this document wrongly claimed an
> Android client and SHA-1 were needed.

## Version numbering

`android/app/build.gradle` derives `versionCode` arithmetically from `versionName`:

```gradle
versionCode major * 10000 + minor * 100 + patch
versionName appVersionName
```

So `0.15.4` → `1504`. This matters because **Play rejects a re-upload with a duplicate
versionCode**, and the previous hardcoded `1` would have blocked every update after the
first. release-please owns `versionName`; `versionCode` follows automatically.

## Permissions

Only two are declared:

| Permission | Why |
|---|---|
| `INTERNET` | Supabase, FCM, AdMob |
| `POST_NOTIFICATIONS` | Android 13+ runtime notification permission |

**No location, no storage, no contacts.** Keeping this list short is what keeps the Play
Data Safety declaration simple. Adding location for the temple-visit feature would move
the app into a sensitive-permission category and force a re-declaration.

## Security posture

- `android:allowBackup="false"` - blocks `adb backup` extraction of app data (closed
  finding S8)
- `FileProvider` is `exported="false"` with granted URI permissions
- The OAuth deep-link filter uses `autoVerify="false"` since it is a custom scheme, not
  an App Link

## Deep linking

```xml
<data android:scheme="org.nithyakarma.app" android:host="auth-callback" />
```

This must stay **exactly** in sync with `NATIVE_OAUTH_REDIRECT` in
`src/hooks/useAuth.jsx:10`. Google OAuth returns here, `@capacitor/app`'s `appUrlOpen`
listener catches it, and `useAuth` completes the Supabase session from the URL fragment.

Renaming the appId means changing the scheme, the manifest, `useAuth.jsx`, **and**
registering a new Google Cloud OAuth client plus adding the new redirect to the Supabase
Auth allow-list. All four together or Google Sign-In breaks.

## AdMob

```xml
<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID"
           android:value="ca-app-pub-2677287550445019~1788696138" />
```

Real app ID and interstitial unit (`src/utils/ads.js`) went live 23 July 2026. `isTesting` /
`initializeForTesting` are now gated on `import.meta.env.DEV`, so dev/CI builds still use
Google's test ad serving and prod always requests the real ad unit.

> The comment in the manifest is accurate and worth heeding: **a missing AdMob app ID
> crashes the app at launch**, so the key must be present even in debug builds.

Ad behaviour (per Intent 0.2): fires after a *verified* save and before the celebration,
capped at one per session, never on a failed save, suppressed when `isAdFree`. Content
rating is set to **G** in the AdMob console, with Dating, Get Rich Quick, Sensationalism,
Sexual & Reproductive Health, and Social Casino Games blocked (Alcohol and Gambling &
Betting are blocked by default as Restricted categories) - a sectarian-adjacent app
cannot afford a gambling or dating ad beside a sandhya prompt.

## Capacitor plugins

| Plugin | Used for |
|---|---|
| `@capacitor/app` | `appUrlOpen` OAuth deep link |
| `@capacitor/core`, `@capacitor/android` | Runtime |
| `@capacitor/haptics` | Celebration feedback (Intent 2.2) |
| `@capacitor/local-notifications` | On-device scheduled nudges |
| `@capacitor/push-notifications` | FCM registration and delivery |
| `@capacitor/preferences` | Local key-value state |
| `@capacitor/share` | WhatsApp referral share |
| `@capacitor-community/admob` | Interstitials |
| `@capacitor-community/in-app-review` | Milestone review prompt |

## Build and run

```bash
cd app
npm run build          # Vite build into dist/
npx cap sync android   # copy web assets + plugin wiring
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n org.nithyakarma.app/.MainActivity
```

**Always rebuild and `cap sync` after touching `src/`** - the Android WebView serves the
copied `dist/`, so a source edit alone changes nothing on device.

### Release builds (Play Store AAB) - manual GitHub workflow (2026-11-11)

Signed AABs are built by `.github/workflows/android-release.yml`, **only** when someone
runs it by hand (GitHub -> Actions -> "android-release (manual)" -> Run workflow, pick a
ref; or `gh workflow run android-release.yml --ref main -f ref=main`). Never on push, PR
or release. It restores the upload key and `google-services.json` from repository
secrets, runs `bundleRelease`, refuses a bundle without FCM config, verifies the
signature (against `ANDROID_UPLOAD_CERT_SHA256`), package and version, uploads the
`.aab` as a 14-day artifact, and wipes the signing material. Release builds through this
workflow need no Android Studio or local keystore (debug builds and the emulator still
run locally as above).

- **Upload key:** the original was lost (on an external drive). A new one was generated
  and Play Console's upload-key reset was requested 2026-11-11; valid from **2026-11-13
  13:29 UTC**. Fingerprints: SHA-256 `A7:E8:75:...:5C:84`, SHA-1 `27:9A:D5:...:77:51`.
  The app signing key is held by Google (Play App Signing) and did not change.
- **Secrets:** `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
  `ANDROID_KEY_PASSWORD`, `GOOGLE_SERVICES_JSON_B64`, `ANDROID_UPLOAD_CERT_SHA256`, and the
  `VITE_*` client config. Set with `gh secret set`; values never in the repo.
- **`gradle.properties`** used to hardcode `org.gradle.java.home` to the old Kali path,
  which broke the workflow; removed in PR #158. Gradle uses `JAVA_HOME` (JDK 21).
- First proven run: 43035334884 -> `nithyakarma-1.2.1-233926768.aab`.

### Driving the emulator on this machine

A display server is available (`DISPLAY=:0`) and an agent can launch an AVD
directly (`emulator -list-avds`, `emulator -avd <name>`) - see the "Android
tooling" section of `docs/TEST-PLAN.md` for the full, current rule (updated
2026-08-21; this note used to say no display server was available, which was
stale). The WebView is still `NAF="true"` regardless, so UI automation is
screenshot-and-tap over adb, not `uiautomator`. Three things reliably
intercept blind taps and must be handled first:

1. The OS notification permission dialog (Android 13+)
2. The driver.js guided tour on first run
3. A live AdMob test interstitial

Seeding `profiles.ad_free_until` into the future removes the third hazard for test runs.

## Related

- Push flow: [07-NOTIFICATIONS.md](07-NOTIFICATIONS.md)
- OAuth handling: [05-FRONTEND.md](05-FRONTEND.md)
