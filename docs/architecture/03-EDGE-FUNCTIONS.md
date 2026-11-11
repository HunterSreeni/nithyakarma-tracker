# 03 - Edge Functions and Scheduling

Deno-based Supabase Edge Functions in `app/supabase/functions/`.

| Function | Lines | Invoked by | Purpose |
|---|---|---|---|
| `send-reminders` | 140 | pg_cron, every 15 min | All scheduled push notifications |
| `send-test-notification` | 67 | Client button | Verify a device's push setup |
| `_shared/push.ts` | 116 | Both | Config loading, FCM and Web Push transports |

---

## Scheduling

One pg_cron job:

```
jobid 1 | send-reminders-every-15min | */15 * * * * | active
```

It POSTs to `https://fkrifejzhnhknkuyhjhp.supabase.co/functions/v1/send-reminders`
with an `Authorization: Bearer <cron_secret>` header, reading `cron_secret` from
`app_config`.

> ### ⚠️ `send-reminders` must stay `verify_jwt: false`
>
> The cron job authenticates with a bearer **`cron_secret`**, not a JWT. The function
> implements that check itself, in its first six lines. If `verify_jwt` is ever set to
> `true`, Supabase rejects every cron request at the platform gate before the function
> body runs, and **all push notifications stop silently** - the cron job still reports
> success, nothing errors in the app, and the only symptom is that reminders never
> arrive.
>
> This is easy to trip: the Supabase MCP `deploy_edge_function` tool **defaults
> `verify_jwt` to `true`**, so omitting the parameter flips it on. That happened during
> the 2026-07-19 deploy (version 8) and was caught and corrected in version 9 within a
> minute. Always pass `verify_jwt: false` explicitly when deploying this function.

The 15-minute cadence means the function must be **idempotent** - it can run up to 4
times inside any notification window. `notification_deliveries` provides that
idempotency (see below).

---

## send-reminders

### Windows

Evaluated in **each user's own timezone**, from `notification_preferences.timezone`
(default `Asia/Kolkata`), via `Intl.DateTimeFormat` with `en-CA` for ISO date output.

| Local time | Slot | Audience |
|---|---|---|
| 08:00 | `nudge_morning` | Anyone with an incomplete day |
| 09:00 | `morning` | Male users tracking Sandhyavandhanam |
| 12:30 | `afternoon` | Male users tracking Sandhyavandhanam |
| 18:30 | `evening` | Male users tracking Sandhyavandhanam |
| 20:00 | `nudge` | Anyone with an incomplete day |

### The smart-suppression logic

This is the part that makes reminders feel considerate rather than nagging. Since
2026-11-09 it lives in `_shared/reminderGate.ts` (`shouldSendReminder`), covered by
`reminderGate.test.ts`; `index.ts` only calls it. (This section previously described an
older "every practice incomplete / all 3 sandhya slots" rule that was replaced on
2026-08-06 by `dayComplete`.)

**For nudge slots** - skip if the user has no *active* (non-archived) practice, and skip
once the day is complete: **any one** scheduled `affects_streak` practice with a counting
log today (`_shared/dayComplete.ts`, mirroring `cadence.js` and the SQL aggregate). Day
completion counts every row's logs, archived included. The 20:00 / 08:00 wording may
switch to the freeze-aware message from `_shared/freezeNudge.ts`.

**For sandhya slots** - skip unless the user is male and has an **active**
Sandhyavandhanam row; then skip if that slot is already logged today. So someone who did
their morning sandhya early never gets the 09:00 reminder.

### Idempotency

Before sending, insert into `notification_deliveries (user_id, reminder_date, slot,
endpoint)`. The UNIQUE index makes a repeat insert fail with Postgres code `23505`, and
**only that code** is treated as "already sent". Any other insert error is logged and
the send is skipped, so a fault cannot masquerade as a duplicate.

> ### Fixed 2026-07-18
>
> The original code was `if (dupErr) continue;` - treating **any** insert error as a
> duplicate. Because the `slot` CHECK constraint omitted `nudge_morning`, every 08:00
> insert failed the constraint, was misread as a duplicate, and the notification was
> silently dropped. Zero `nudge_morning` rows had ever been written while the four
> permitted slots each had 13-17. **The 08:00 morning nudge had never fired for anyone.**
>
> Closed by migration `20260718170117_notification_deliveries_nudge_morning_slot` plus
> the narrowed error handling described above.
>
> **Confirmed working 2026-07-19.** `nudge_morning` now has real delivery rows, the
> first ever written. The migration alone was enough to restore delivery, since the
> already-deployed function emitted the right slot name all along.
>
> The narrowed error handling reached production separately, in **version 9**
> (2026-07-19). Versions 1-7 still carried `if (dupErr) continue;`. That deploy also
> shipped the emoji removal from `TITLES` that commit `0f2d7aa` made on 2026-07-15 -
> the repo and the deployed function had drifted for four days, so push titles carried
> emoji the app itself had already dropped.

### Transports

Dispatched per subscription row by `platform`:
- `android` → `sendFCM()` - Firebase Cloud Messaging, `endpoint` holds the FCM token
- `web` → `sendWebPush()` - VAPID-signed Web Push, using `p256dh` + `auth_key`

---

## send-test-notification

Client-invoked from `NotificationSettings`, sends a single push to all of the calling
user's subscriptions. Used to verify a device is correctly registered.

> On Android this only *looks* like it did nothing if the app is in the foreground -
> Android hands foreground data messages to the app rather than the system tray. The
> `pushNotificationReceived` listener in `utils/pushAndroid.js:50` raises a local
> notification to cover that case (this was bug B6, now fixed).

---

## _shared/push.ts

| Export | Purpose |
|---|---|
| `loadConfig()` | Reads VAPID keys and email from `app_config` |
| `sendFCM()` | FCM HTTP v1 send |
| `sendWebPush()` | VAPID-signed Web Push send |

`web-push` is pinned to `npm:web-push@3.6.7`. An unpinned import picked up 4.0.0 (ESM, no
default export) and broke `send-reminders` at boot (503) on the v17 redeploy, 2026-11-09.
After any redeploy, probe it: an unauthenticated POST must return **401** (booted), not
**503** (boot error). Current prod: `send-reminders` v19 (2026-11-09, from `main`).

---

## Secrets

**Names only. Never commit values.**

| Secret | Location | Used by |
|---|---|---|
| `cron_secret` | `app_config` row | pg_cron authenticates to the function |
| `vapid_private_key` | `app_config` row | Web Push signing |
| `vapid_public_key` | `app_config` row | Web Push signing |
| `vapid_email` | `app_config` row | VAPID contact |
| `SUPABASE_URL` | Edge function env | Both functions |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge function env | Both functions |
| `VITE_VAPID_PUBLIC_KEY` | Netlify build env | Client subscribe |
| Firebase admin key | `~/.secrets/` (outside repo) | FCM |

### History worth knowing

- **July 2026:** VAPID private key and cron secret were committed in plaintext inside a
  migration (finding S1). Both have been rotated. The migration file is still in git
  history.
- **July 2026:** a production push outage was caused by `service_role` lacking explicit
  table GRANTs. New `sb_secret_` keys do **not** bypass grants the way older service keys
  did. Fixed by `20260711122657_service_role_read_grants`.
- **July 2026:** prod-only subscribe failure traced to a truncated
  `VITE_VAPID_PUBLIC_KEY` in Netlify env (missing leading character).

> Storing secrets as table rows remains a compromise. Edge function env vars or Supabase
> Vault is the correct destination.

## Related

- Client-side push: [07-NOTIFICATIONS.md](07-NOTIFICATIONS.md)
- `notification_deliveries` schema: [01-DATABASE.md](01-DATABASE.md)
