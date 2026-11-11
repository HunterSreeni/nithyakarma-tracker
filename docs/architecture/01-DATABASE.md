# 01 - Database

Supabase project `fkrifejzhnhknkuyhjhp`, Postgres 17.6.1.141, schema `public`.
**RLS is enabled on all 15 tables.** Verified 18 July 2026, columns refreshed 20 July 2026
against a live schema pull (see `README.md`'s "Keeping this current" for the regen query).
`monthly_specials` and `panchangam_observances` (added 20/23 July 2026) were missing from
this doc entirely until 2 August 2026 - documented below from migration DDL, not a fresh
live pull. All 6 migrations applied 4 August 2026 (`submit_practice_log` bool_or/tier_up,
`decay_stale_streaks`, the `monthly_specials` calendar/month reshape plus Tamil-month
seed, Avani Avittam/`advance_notify`) - see
[04-MIGRATIONS.md](04-MIGRATIONS.md#2-4-august-2026) - are reflected below and are live.

Row counts below are production values at verification time and are indicative only.

## Table index

| Table | Rows | Purpose |
|---|---|---|
| [`profiles`](#profiles) | 5 | The account holder: identity, streak, punya, perks |
| [`family_members`](#family_members) | 0 | Children tracked by a parent (Bala Sabha) |
| [`practices`](#practices) | 15 | The catalog of observances |
| [`user_practices`](#user_practices) | 7 | Which subject tracks which practice |
| [`practice_logs`](#practice_logs) | 23 | Every completion event |
| [`referrals`](#referrals) | 1 | Referrer to referred edges |
| [`learning_progress`](#learning_progress) | 4 | Verses marked learned |
| [`panchangam_days`](#panchangam_days) | 365 | Precomputed daily panchangam |
| [`notification_preferences`](#notification_preferences) | 3 | Opt-in and timezone |
| [`push_subscriptions`](#push_subscriptions) | 3 | FCM tokens and web-push endpoints |
| [`notification_deliveries`](#notification_deliveries) | 59 | Send ledger, doubles as dedupe |
| [`analytics_events`](#analytics_events) | 151 | First-party event stream |
| [`app_config`](#app_config) | 5 | Server-side config and secrets |
| [`monthly_specials`](#monthly_specials) | 24 | One row per Tamil or Malayalam month, drives `MonthlySpecialBanner` |
| [`panchangam_observances`](#panchangam_observances) | 17 | Rule table for tharpanam/auspicious-day notifications |

---

## profiles

The account-level subject. One row per auth user; `id` is the `auth.users` id.

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | FK `auth.users.id` |
| `display_name` | text | |
| `gender` | text | CHECK in (`male`, `female`) |
| `referral_code` | text UNIQUE | `substr(md5(gen_random_uuid()::text), 1, 8)` |
| `referred_by` | uuid NULL | FK `profiles.id` |
| `ad_free_until` | date NULL | Gates ads; set by referral, later by subscription |
| `reminder_times` | jsonb | `{"morning":"09:00","afternoon":"12:30","evening":"18:30"}` |
| `punya` | integer | `0` |
| `current_streak` | integer | `0` |
| `best_streak` | integer | `0` |
| `last_complete_date` | date NULL | Drives streak/freeze arithmetic |
| `leaderboard_opt_in` | boolean | `false` - opt **in**, privacy-safe default |
| `freeze_credits` | integer | `1` |
| `community_enabled` | boolean | `false` |
| `created_at` | timestamptz | `now()` |

**Indexes:** `profiles_pkey (id)`, `profiles_referral_code_key (referral_code)` UNIQUE,
`idx_profiles_referred_by (referred_by)`

**RLS:** `select`, `insert` and `update` policies, all `id = auth.uid()`. A user can
only ever see their own row through the client. **No delete policy or grant since
2026-11-09** (`20261109140000_block_profile_self_delete.sql`): deleting just the profile
row cascaded away the `referrals` row and let a user re-apply a referral for repeat
rewards. Account deletion goes through `delete_account` (the `auth.users` cascade).

**Column-level grants (2026-11-09, `20261109120000_lock_reward_columns.sql`):**
`authenticated` may INSERT only `id, display_name, gender, is_married,
panchangam_tradition` and UPDATE only `display_name, is_married, panchangam_tradition,
leaderboard_opt_in, community_enabled, timezone`. `punya`, `ad_free_until`,
`freeze_credits`, streaks, `last_complete_date`, `referred_by` and `referral_code` are
written only by SECURITY DEFINER RPCs. `gender` is insert-only (changing it would
bypass `check_sandhya_eligibility`).

> Note: `get_leaderboard` is SECURITY DEFINER and therefore reads other profiles by
> design, gated on `leaderboard_opt_in`. See [02-RPCS.md](02-RPCS.md).

---

## family_members

Children whose observances a parent tracks. Has its own punya, streak and freeze
credits - structurally a parallel subject to `profiles`.

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `parent_id` | uuid | FK `profiles.id` ON DELETE CASCADE |
| `name` | text | |
| `gender` | text | CHECK in (`male`, `female`) |
| `upanayanam_done` | boolean | `false` - gates Sandhyavandhanam eligibility |
| `bala_sabha_opt_in` | boolean | `false` |
| `punya` | integer | `0` |
| `current_streak` | integer | `0` |
| `best_streak` | integer | `0` |
| `last_complete_date` | date NULL | |
| `freeze_credits` | integer | `1` |
| `created_at` | timestamptz | `now()` |

**Indexes:** `family_members_pkey (id)`, `idx_family_members_parent (parent_id)`

**RLS:** one `ALL` policy, `parent_id = auth.uid()`. Column grants (2026-11-09): `authenticated` may INSERT only `parent_id, name, gender, upanayanam_done, bala_sabha_opt_in` and UPDATE only `name, bala_sabha_opt_in`; punya, streaks and freezes are RPC-only.

> **0 rows in production.** Bala Sabha is described as a key differentiator but has
> never been exercised by a real user. Flagged in [09-STATUS-LEDGER.md](09-STATUS-LEDGER.md).

---

## practices

The catalog. Read-only to clients; seeded and extended by migration.

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | integer PK | `nextval('practices_id_seq')` |
| `slug` | text UNIQUE | |
| `name` | text | |
| `icon` | text | `'🕉️'` |
| `cadence` | text | CHECK in (`daily`, `daily_count`, `weekly`, `sequence`) |
| `weekday` | integer NULL | CHECK 0-6, only meaningful for `weekly` |
| `target_count` | integer NULL | For `daily_count` |
| `sequence_length` | integer NULL | For `sequence`, wraps back to 1 |
| `is_sandhyavandhanam` | boolean | `false` - triggers three-slot handling |
| `active` | boolean | `true` - inactive rows are invisible via RLS |
| `has_learning_content` | boolean | `false` |
| `punya_value` | integer | `5` |
| `affects_streak` | boolean | `true` - `false` for `hanuman-chalisa`; excluded from the day-completion `bool_and` in `submit_practice_log` so a Learning-page log can't permanently block the streak (migration `20260719060618`) |

**Indexes:** `practices_pkey (id)`, `practices_slug_key (slug)` UNIQUE

**RLS:** `SELECT` for `authenticated` where `active`. No write policy - catalog changes
are migrations only.

> The `cadence` CHECK is the constraint that must be extended to add `thithi` support
> (Phase 3 of the Phase 2 plan).

---

## user_practices

The join between a subject and a practice. `family_member_id NULL` means the practice
belongs to the account holder.

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `owner_id` | uuid | FK `profiles.id` |
| `family_member_id` | uuid NULL | FK `family_members.id` |
| `practice_id` | integer | FK `practices.id` |
| `current_streak` | integer | `0` - per-practice streak |
| `best_streak` | integer | `0` |
| `last_log_date` | date NULL | |
| `sequence_position` | integer | `0` |
| `archived_at` | timestamptz NULL | set when the user removes the practice (soft archive, 2026-11-09) |
| `created_at` | timestamptz | `now()` |

**Indexes:** `user_practices_pkey (id)`, `idx_user_practices_family_member`,
`idx_user_practices_practice`, and

```sql
user_practices_unique UNIQUE (owner_id,
  COALESCE(family_member_id, '00000000-0000-0000-0000-000000000000'::uuid), practice_id)
```

The `COALESCE` sentinel is the idiom used throughout this schema to make a nullable
column participate in a unique constraint.

**RLS:** one `ALL` policy, `owner_id = auth.uid()`. Column grants (2026-11-09):
`authenticated` may INSERT only `owner_id, family_member_id, practice_id` and has **no
UPDATE** - archive/restore goes through `set_practice_archived`.

**Triggers:** `check_sandhya_eligibility` (BEFORE INSERT) rejects Sandhyavandhanam for
non-male profiles, and for children without `upanayanam_done`;
`sandhya_eligibility_on_restore` re-runs the same gate when an archived row is restored.

**Soft archive:** removing an anushtanam sets `archived_at`; the row, its logs, punya and
streak history stay. Re-adding restores the same row. Sandhyavandhanam is not removable.
`submit_practice_log` refuses new logs on an archived row; day completion still counts
its past logs.

---

## practice_logs

One row per completion. For Sandhyavandhanam, three rows per day (one per slot).

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `user_practice_id` | uuid | FK `user_practices.id` |
| `owner_id` | uuid | FK `profiles.id` |
| `log_date` | date | `CURRENT_DATE`, overridden by the client's local date |
| `slot` | text NULL | CHECK in (`morning`, `afternoon`, `evening`) |
| `count` | integer NULL | For `daily_count` practices |
| `sequence_position` | integer NULL | For `sequence` practices |
| `counts_toward_streak` | boolean | `true` |
| `created_at` | timestamptz | `now()` |

**Indexes:** `practice_logs_pkey (id)`, `idx_practice_logs_owner`, `practice_logs_date`,
and

```sql
practice_logs_unique UNIQUE (user_practice_id, log_date, COALESCE(slot, 'day'))
```

**RLS:** `SELECT` and `DELETE` only, both `owner_id = auth.uid()`.
**There is deliberately no INSERT or UPDATE policy** - the only write path is the
SECURITY DEFINER `submit_practice_log` RPC. This is the schema's most important
security property.

`counts_toward_streak = false` exists so a log can record an observance without
advancing the streak (used for exempt/backfilled entries).

---

## referrals

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `referrer_id` | uuid | FK `profiles.id` |
| `referred_id` | uuid UNIQUE | FK `profiles.id` - a user can only be referred once |
| `created_at` | timestamptz | `now()` |

**Indexes:** `referrals_pkey`, `referrals_referred_id_key` UNIQUE, `idx_referrals_referrer`

**RLS:** `SELECT` where the caller is either side of the edge. Writes go through
`apply_referral`, which enforces a **5-per-24-hours cap per referrer**.

---

## learning_progress

One row per verse learned, per subject. Same shape and RLS pattern as `practice_logs`.

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `owner_id` | uuid | FK `profiles.id` ON DELETE CASCADE |
| `family_member_id` | uuid NULL | FK `family_members.id` ON DELETE CASCADE |
| `content_slug` | text | e.g. `hanuman-chalisa` |
| `verse_id` | text | |
| `learned_at` | timestamptz | `now()` |

**Indexes:** `learning_progress_pkey`, and

```sql
learning_progress_unique UNIQUE (owner_id,
  COALESCE(family_member_id, '000...0'::uuid), content_slug, verse_id)
```

**RLS:** `select`, `insert`, `delete`, all `owner_id = auth.uid()`. No `update` -
learning a verse is append-only.

---

## panchangam_days

Precomputed one row per calendar day. See [08-PANCHANGAM.md](08-PANCHANGAM.md) for how
it is generated.

| Column | Type |
|---|---|
| `date` | date **PK** |
| `thithi` | text |
| `nakshatra` | text |
| `rahu_kalam_start` / `rahu_kalam_end` | text |
| `yamagandam_start` / `yamagandam_end` | text |
| `gulika_kalam_start` / `gulika_kalam_end` | text |
| `tamil_month` / `tamil_day` | text / integer |
| `malayalam_month` / `malayalam_day` | text / integer |
| `varsham_name` | text |
| `kollavarsham_year` | integer, NOT NULL | Kerala's own year count (Malayalam Era), separate from `varsham_name`'s 60-cycle name - rolls over at Chingam 1, not Mesha Sankranti. Added `20260719110709`, backfilled and made NOT NULL in `20260719110828` |

**Indexes:** `panchangam_days_pkey (date)`

**RLS:** `SELECT` for `authenticated`, `USING (true)` - the whole table is readable by
any signed-in user. Writes are service-role only (grant-level, no policy).

**Current contents:** 365 rows covering 2026, computed for Kochi, Kerala
(9.9312N, 76.2673E). Kalam times are sunrise-based and drift for other locations.

---

## notification_preferences

| Column | Type | Default |
|---|---|---|
| `user_id` | uuid **PK** | FK `profiles.id` |
| `enabled` | boolean | `false` |
| `timezone` | text | `'Asia/Kolkata'` |
| `updated_at` | timestamptz | `now()` |

**RLS:** one `ALL` policy, `user_id = auth.uid()`.

Migration `20260716151502_normalize_timezone_alias` normalized the deprecated
`Asia/Calcutta` alias to `Asia/Kolkata`.

---

## push_subscriptions

Holds both transports. For Android, `endpoint` is the FCM token; for web it is the
push service URL and `p256dh`/`auth_key` carry the VAPID keys.

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `user_id` | uuid | FK `profiles.id` |
| `endpoint` | text | FCM token or web-push endpoint URL |
| `p256dh` | text NULL | Web push only |
| `auth_key` | text NULL | Web push only |
| `platform` | text | `'web'`, CHECK in (`web`, `android`) |
| `created_at` | timestamptz | `now()` |

**Indexes:** `push_subscriptions_pkey`, `idx_push_subs_user_platform (user_id, platform)`,
`push_subscriptions_user_endpoint_key (user_id, endpoint)` UNIQUE

**RLS:** one `ALL` policy, `user_id = auth.uid()`.

**Trigger `push_subscriptions_single_owner` (2026-11-08):** BEFORE INSERT, SECURITY
DEFINER - deletes any row for the same `endpoint` held by another user, so one device
token / browser subscription belongs only to the latest account to register it. Fixes
duplicate pushes on a shared phone (a client-side delete of another user's row was a
silent no-op under RLS).

---

## notification_deliveries

The send ledger. Its unique index is the **idempotency mechanism** - the sender inserts
before sending and treats a duplicate-key error as "already sent, skip".

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `user_id` | uuid | FK `profiles.id` |
| `reminder_date` | date | The user's **local** date (for `observance_advance`, the *future* date being advance-notified, not today) |
| `slot` | text | CHECK in (`morning`, `afternoon`, `evening`, `nudge`, `nudge_morning`, `tharpanam`, `observance`, `observance_advance`) - this doc listed only the first 5 until 2 Aug 2026; `tharpanam`/`observance` were added 23 July, `observance_advance` 4 August |
| `endpoint` | text | Truncated to 500 chars by the sender |
| `sent_at` | timestamptz | `now()` |

**Indexes:** `notification_deliveries_pkey`, and

```sql
UNIQUE (user_id, reminder_date, slot, endpoint)
```

**RLS:** `SELECT` only, `user_id = auth.uid()`. Inserts are service-role.

> ### Fixed 2026-07-18: the morning nudge had never been sent
>
> Until migration `20260718170117_notification_deliveries_nudge_morning_slot`, this
> CHECK omitted `nudge_morning` - the slot name `send-reminders/index.ts:45` emits for
> the 08:00 window. Every insert failed the constraint, and the sender's
> `if (dupErr) continue;` swallowed the failure as "already sent" and skipped the user.
> The 08:00 nudge was silently dropped for every user, every day, since launch.
>
> **Evidence at the time:** `afternoon` 13 rows, `evening` 17, `morning` 14, `nudge` 15,
> and **zero `nudge_morning` rows, ever**. The four working slots mapped exactly to
> their IST windows (03:30 UTC = 09:00 IST, 07:00 = 12:30, 13:00 = 18:30, 14:30 = 20:00);
> the 08:00 IST window (02:30 UTC) was entirely absent.
>
> The sender's error handling was also narrowed to Postgres code `23505` so that only a
> genuine unique violation is treated as "already sent" - any other insert failure now
> logs instead of vanishing.
>
> **Lesson worth keeping:** a catch-all `if (err) continue` on a dedupe path converts
> every future schema mismatch into silent data loss. This one hid for months.

---

## analytics_events

First-party analytics. No third-party vendor, no PII in `props`.

| Column | Type | Default |
|---|---|---|
| `id` | bigint PK | identity, ALWAYS |
| `user_id` | uuid NULL | FK `auth.users.id` |
| `event` | text | |
| `props` | jsonb | `'{}'` |
| `platform` | text NULL | |
| `created_at` | timestamptz | `now()` |

**Indexes:** `analytics_events_pkey`, `idx_analytics_events_user_time (user_id, created_at)`,
`idx_analytics_events_event_time (event, created_at)`

**RLS:** `INSERT` only, for `authenticated`, `WITH CHECK (user_id = auth.uid())`.
Clients can write events but **cannot read them back** - there is no SELECT policy.

---

## app_config

Key-value server config. **Contains secrets.**

| Column | Type |
|---|---|
| `key` | text **PK** |
| `value` | text |

**RLS:** enabled with **no policy at all** - intentional. Only `service_role` has table
grants, so it is unreachable from any client.

Holds `vapid_private_key`, `vapid_public_key`, `vapid_email`, `cron_secret`. The pg_cron
job reads `cron_secret` from here to authenticate to the edge function.

> Secrets in table rows is a known compromise. They were rotated in July 2026. Edge
> function env vars or Supabase Vault is the better long-term home. See
> [09-STATUS-LEDGER.md](09-STATUS-LEDGER.md).

---

## monthly_specials

Drives `MonthlySpecialBanner` on the Today page - a general framework, not
Karkidakam-specific. Added `20260720140000` with one seed row (Karkidakam, PK
`malayalam_month` only). `20260802150000` filled in the other 11 Malayalam months and
**reshaped the key** from `malayalam_month` to `(calendar, month)` - `profiles.
panchangam_tradition` already lets a user pick Tamil or Malayalam (`PanchangamBox.jsx`),
but the original single-calendar key meant `MonthlySpecialBanner` could only ever show
the Malayalam row regardless of that preference. `20260804060000` then seeded the Tamil
side (`calendar = 'tamil'`) so the (default) Tamil-tradition user actually gets a banner
too. Purely additive to add another month later: one row, no code change.

| Column | Type | Default / Constraint |
|---|---|---|
| `calendar` | text NOT NULL | **Added `20260802150000`.** CHECK in (`'tamil'`, `'malayalam'`) |
| `month` | text NOT NULL | **Renamed from `malayalam_month` `20260802150000`.** e.g. `'Karkidakam'`, `'Margazhi'` - spelling matches `panchangam_days.malayalam_month`/`.tamil_month` exactly |
| `title` | text NOT NULL | |
| `subtitle` | text NOT NULL | One-sentence description |
| `route` | text NULL | In-app route to link to. **Nullable since `20260802150000`** - most months don't have a dedicated page yet, and render as an info-only banner (no link) instead |

**PK:** `(calendar, month)` - replaced the old `malayalam_month`-only PK in `20260802150000`.

**RLS:** `SELECT` for `authenticated`, `USING (true)`. No insert/update policy - writes
are service-role only (migration writes via `INSERT`, no client-facing write path).

**Current contents:** 24 rows - 12 Malayalam, 12 Tamil (one per month in each calendar).
`('malayalam', 'Karkidakam')` -> `/ramayana-masam` and `('malayalam', 'Kanni')` ->
`/learning/devi-mahatmyam` are the only two with a real route; every other row (all 12
Tamil rows included) has `route = null` and renders as an info-only banner - none of the
Tamil months tie naturally to an existing tracked practice or reading page yet.

`MonthlySpecialBanner.jsx` reads `profile.panchangam_tradition` (default `'tamil'`) to
pick `calendar`, and the matching `day.tamil_month`/`day.malayalam_month` field to pick
`month` - mirroring the branch `PanchangamBox.jsx` already used for the panchangam info
box.

---

## panchangam_observances

A small static **rule table**, not per-date rows - tharpanam and auspicious-day
("observance") push notifications. See
[07-NOTIFICATIONS.md](07-NOTIFICATIONS.md#system-3-tharpanam-and-auspicious-day-observance-notifications)
for the full matching design (`day_offset`, priority tiebreaks, the pure `bestMatch()`/
`bestAdvanceMatch()` functions). Added `20260723053622`, extended `20260723060516` (more
festivals) and `20260802153000` (Avani Avittam + `advance_notify`).

| Column | Type | Default / Constraint |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `key` | text UNIQUE | e.g. `'monthly_amavasya'`, `'avani_avittam'` |
| `category` | text | CHECK in (`tharpanam`, `observance`) |
| `title` | text | |
| `message` | text | |
| `match_thithi` | text NULL | |
| `match_tamil_month` | text NULL | |
| `match_tamil_day` | int NULL | |
| `match_malayalam_month` | text NULL | |
| `match_malayalam_day` | int NULL | |
| `match_nakshatra` | text NULL | |
| `day_offset` | int | `0` - which neighboring `panchangam_days` row to match against, see 07-NOTIFICATIONS.md |
| `priority` | int | `0` - tiebreak when multiple rules match the same day |
| `advance_notify` | boolean | `true` - added `20260802153000`. `false` only for `monthly_amavasya`; gates the "in 3 days" push, see 07-NOTIFICATIONS.md |

All `match_*` columns are nullable; a rule matches when every **non-null** `match_*`
column equals the corresponding `panchangam_days` column - `null` means "don't care".

**RLS:** `SELECT` for `authenticated`, `USING (true)`. Writes are service-role only.

**Current contents:** 17 rows (16 as of 23 July 2026, plus `avani_avittam` added
2 August 2026).

---

## Grants summary

Table grants are the second layer under RLS, and they matter: a July 2026 outage was
caused by `service_role` lacking explicit grants (new `sb_secret_` keys do **not**
bypass grants).

| Role | Pattern |
|---|---|
| `anon` | `REFERENCES, TRIGGER, TRUNCATE` only on every table - effectively no data access |
| `authenticated` | Full DML on most tables except `app_config`; RLS does the real gating. **Exceptions (2026-11-09):** column-level INSERT/UPDATE allow-lists on `profiles`, `family_members` and `user_practices` (see those sections), and no DELETE on `profiles` |
| `service_role` | Read-only on `practices`, `profiles`, `user_practices`, `practice_logs`; full DML on `app_config`, `notification_deliveries`, `notification_preferences`, `push_subscriptions`; INSERT/SELECT/UPDATE on `panchangam_days` |

`service_role` deliberately has **no write access** to `practice_logs` or `profiles` -
the reminder function reads state but can never mutate a user's record.

## Related

- Function behaviour: [02-RPCS.md](02-RPCS.md)
- Migration history: [04-MIGRATIONS.md](04-MIGRATIONS.md)
