# Nithyakarma v2 plan

Status: **backlog, nothing built** (started 2026-11-15). Each item gets its own
detailed plan for Sreeni's approval before any code. Suggested order: Jadhagam
matching -> device-only sign-out -> UI/UX redesign.

## 1. Jadhagam (horoscope) matching

Decisions so far (Sreeni, 2026-11-14):

- **In the app**, deterministic rules, **no AI**. Aim for a detailed report on the
  level of ProKerala's porutham report, written in our own words (never copied).
- **Traditions:** Tamil Brahmin (Tambram) style first, which some Kerala families
  also follow; then Kerala; then other South Indian traditions. Each tradition is a
  separate rule table (like the Tamil Nadu vs Kerala panchangam day-1 split).
- **Inputs:**
  - **Birth date, time and place (primary):** place is required, for the time zone
    (correct UTC conversion, including historical rules) and for lat/lon (lagna).
    Offline city picker with IANA time zones.
  - **Pick nakshatra + rasi (quick path):** 10 poruthams only, clearly labelled with
    which checks were skipped.
  - **Copy a paper chart into a 12-box South Indian grid (later):** replaces "upload
    a chart" (a photo cannot be read without AI); reused by the later jadhagam
    creation feature.
- **Calculation:** sidereal (Lahiri) Moon via `swisseph-v2` (already used by the
  panchangam generator) -> nakshatra, pada, rasi, lagna.
- **Report:** the 10 poruthams (Dina, Gana, Mahendra, Stree Deergha, Yoni, Rasi, Rasi
  Adhipathi, Vasya, Rajju, Vedha) with Rajju/Vedha as hard blockers; papasamyam and
  chevvai dosham when full birth details exist. Each result shows the rule, the
  inputs and its published source. A breakdown, not a yes/no verdict, plus a
  disclaimer. Warning when a birth time sits near a nakshatra boundary. Optional
  same-gotra (sagotra) check.
- **Privacy:** computed on the device; v1 stores nothing; birth details never go to
  PostHog.
- **Verification:** every rule table cited to a published source and spot-checked
  against the printed panchangam books; boundary-case tests.

## 2. Device-only sign-out (Sreeni, 2026-11-15)

**Now:** `signOut()` in `app/src/hooks/useAuth.jsx` uses supabase-js's default
`global` scope, so signing out on one phone signs the user out on **every** device.
(It also means every CI e2e run signs the e2e account out everywhere, including the
USB test phone.)

**v2 behaviour:**

- **Sign out** affects **only this device** (`signOut({ scope: 'local' })`).
- **Changing the password** shows a prompt first: "Changing your password will sign
  you out on all your devices." After confirmation the password changes and the
  other sessions are revoked (`scope: 'others'`, or `'global'`; Sreeni to choose
  whether the current device stays signed in).
- `useAuth.jsx` is a protected surface (`AGENTS.md`): needs tests for both paths,
  updating the e2e session helper comment (`app/e2e/helpers/session.js`), and
  checking that push-token release on sign-out still only drops this device.

## 3. UI/UX redesign

To be planned after Jadhagam matching. No design doc exists yet.
