import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { Capacitor } from '@capacitor/core'
import { supabase } from '../lib/supabase'
import { track } from '../utils/analytics'
import { clearTodayCache } from '../utils/todayCache'
import { clearHistoryCache } from '../utils/historyCache'
import { deviceTimezone } from '../utils/timezone'
import { queryClient, withDeadline, unwrap } from '../lib/queryClient'
import { useDataLifecycle } from './useDataLifecycle'
import { cancelAllReminders } from '../utils/notifications'
import { releaseFCMToken } from '../utils/pushAndroid'
import { releaseWebPushEndpoint } from '../utils/webPush'
import { signInWithApple, revokeAppleBeforeDelete, APPLE_MANUAL_REVOKE_NOTE, APPLE_NOTE_KEY } from '../utils/appleAuth'

const AuthContext = createContext(null)

// Custom scheme Google OAuth returns to on native (AndroidManifest.xml has the
// matching intent-filter). Web keeps using window.location.origin.
const NATIVE_OAUTH_REDIRECT = 'org.nithyakarma.app://auth-callback'

// Last-known session/profile/familyMembers, so a cold restart (Android kills
// the WebView process after long backgrounding - see App.jsx's Gate() watchdog
// comment) can paint the app instantly from what we showed last time instead
// of blocking behind a fresh getSession()+loadProfile() round trip, which on a
// stale/expired token can legitimately take up to ~30-40s (auth-js's own
// refresh-retry budget). Self-corrects once that real fetch resolves - see
// loadProfile() below, which is the sole writer, and signOut()/the "no
// session" branches below, which are the sole clearers.
const PROFILE_CACHE_KEY = 'nk_profile_cache_v1'

function readProfileCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(PROFILE_CACHE_KEY))
    return cached?.userId ? cached : null
  } catch {
    return null // corrupt JSON / private-mode storage access - just skip the cache
  }
}

function writeProfileCache(session, profile, familyMembers) {
  try {
    localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({
      userId: session.user.id, email: session.user.email, profile, familyMembers,
    }))
  } catch {
    // quota / private mode - caching is an optimization, not required
  }
}

function clearProfileCache() {
  try { localStorage.removeItem(PROFILE_CACHE_KEY) } catch { /* ignore */ }
}

// AI-DEV NOTE: the in-memory React Query cache outlives a sign-out, so a
// second account on a shared device could briefly see the first one's
// leaderboard/history. Wipe it with the localStorage caches.
function clearAllCaches() {
  clearProfileCache(); clearTodayCache(); clearHistoryCache()
  queryClient.clear()
}

// Marks, profile edits (leaderboard opt-in) and family changes move Sabha
// scores/visibility; without this the board stays stale for its 30s staleTime.
function invalidateLeaderboard() {
  queryClient.invalidateQueries({ queryKey: ['leaderboard'] }).catch(() => {})
}

export function AuthProvider({ children }) {
  // Cheap (a few KB of JSON) - fine to read once per render rather than thread
  // through a ref, and only its first-render value is ever used below.
  const cached = readProfileCache()
  const [session, setSession] = useState(cached && { user: { id: cached.userId, email: cached.email } })
  const [profile, setProfile] = useState(cached?.profile ?? null)
  const [familyMembers, setFamilyMembers] = useState(cached?.familyMembers ?? [])
  // null = self, otherwise a family_members row (parent tracks the child)
  const [selectedMember, setSelectedMember] = useState(null)
  const [loading, setLoading] = useState(!cached)
  // AI-DEV NOTE: `profile === null` alone cannot tell "not fetched yet" from
  // "this account has no profile". Gate must show Onboarding ONLY on 'absent':
  // on 'unknown'/'loading' an existing user saw the onboarding intro flash on
  // every fresh sign-in, and on a failed fetch they were stranded on it (its
  // submit then hit a duplicate-key error). 'error' gets a Retry screen.
  // States: unknown -> loading -> present | absent | error. A cached/loaded
  // profile stays 'present' through background refreshes, even failed ones.
  const [profileStatus, setProfileStatus] = useState(cached?.profile ? 'present' : 'unknown')
  const [sessionValidated, setSessionValidated] = useState(false)
  const dataLifecycle = useDataLifecycle()
  // Set only by createProfile() completing - the one true "onboarding just
  // finished" signal. Session-appears-before-profile-loads is NOT a reliable
  // proxy for this: it also happens on every live sign-in of an *existing*
  // user, since profile is fetched in a separate async call after the auth
  // event fires (see the sign-in bug this replaced, 2026-07-23).
  const [justOnboarded, setJustOnboarded] = useState(false)
  const clearJustOnboarded = useCallback(() => setJustOnboarded(false), [])

  // Parallel, not sequential: each Supabase call is independently capped at
  // REQUEST_TIMEOUT_MS (see lib/supabase.js), but two of those stacked one
  // after another can still add up to ~2x that on a just-reconnected network
  // (e.g. resuming from a long background), delaying the load enough to risk
  // the "Taking longer than expected" Reload wall instead of finishing
  // normally.
  // AI-DEV NOTE: this comment used to name a "15s stuck watchdog" in App.jsx's
  // Gate(). That number is stale - STUCK_TIMEOUT_MS was raised to 55s
  // (2026-08-09/10) once it was understood that auth-js retries a timed-out
  // refresh internally for ~30s, so a 15s wall fired mid-recovery. Keep this
  // load parallel regardless: the watchdog headroom is budgeted against
  // getSession() + one loadProfile, not two serial profile calls. If you
  // change either timeout, update the other's comment too - App.jsx:53 and
  // lib/supabase.js:37 are the two sources of truth.
  // Takes the full session (not just the id) so it can key the cache by
  // session.user.email too - see writeProfileCache above.
  // AI-DEV NOTE: Protected streak/freeze refresh connection. This must reload
  // both profile and family-member subject state, preserve timezone alignment,
  // and replace the selected-member snapshot after a mark. Do not change
  // without Sreeni's explicit instruction; see AGENTS.md.
  const loadProfile = useCallback(async (session) => {
    const uid = session.user.id
    setProfileStatus(s => s === 'present' ? s : 'loading')
    let result
    try {
      result = await queryClient.fetchQuery({
        queryKey: ['profile', uid],
        staleTime: 0,
        queryFn: async () => {
          const [profileResult, familyResult] = await withDeadline(Promise.all([
            supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
            supabase.from('family_members').select('*').eq('parent_id', uid).order('name'),
          ]), 'Profile refresh')
          return {
            profile: unwrap(profileResult) ?? null,
            familyMembers: unwrap(familyResult) ?? [],
          }
        },
      })
    } catch (err) {
      setProfileStatus(s => s === 'present' ? s : 'error')
      throw err
    }
    let profile = result.profile
    const familyMembers = result.familyMembers
    // Keep profiles.timezone tracking the device. It drives decay_stale_streaks'
    // idea of "today" for this account and its children (migration
    // 20260810120000), so a stale value costs the user a streak at the wrong
    // local midnight. Doing it here rather than only in the notification
    // toggle matters: most accounts never reach that toggle, and this also
    // follows the user when they move between India and the UAE. Optimistic
    // locally, fire-and-forget remotely - a failed write just retries next load.
    const tz = deviceTimezone()
    if (profile && profile.timezone !== tz) {
      profile = { ...profile, timezone: tz }
      try {
        supabase.from('profiles').update({ timezone: tz }).eq('id', uid).then(undefined, () => {})
      } catch { /* a background write must never break the load path */ }
    }
    setProfile(profile)
    setProfileStatus(profile ? 'present' : 'absent')
    setFamilyMembers(familyMembers)
    // selectedMember is a row snapshot taken when the chip was tapped
    // (ProfileSwitcher), so it goes stale the moment that child's streak /
    // freeze_credits / last_complete_date change. Re-point it at the freshly
    // loaded row. Without this, marking a practice for a child leaves the
    // Today card reading the pre-mark values - which since utils/streak.js
    // landed means the "you missed yesterday, mark today or it resets" banner
    // stays up after the freeze has already been spent and the streak saved.
    // Drops the selection if that child no longer exists.
    setSelectedMember(prev => prev ? (familyMembers.find(f => f.id === prev.id) ?? null) : null)
    writeProfileCache(session, profile, familyMembers)
    return { profile, familyMembers }
  }, [])

  useEffect(() => {
    let mounted = true
    // IMPORTANT: this callback must remain synchronous. auth-js may hold its
    // session lock until the callback returns. Awaiting any Supabase query here
    // makes that query wait for the same lock and deadlocks the entire client.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return
      setSession(nextSession)
      setSessionValidated(true)
      if (!nextSession) {
        setProfile(null); setFamilyMembers([]); setSelectedMember(null); setProfileStatus('unknown')
        clearAllCaches()
        setLoading(false)
      }
    })

    // The profile effect below performs database work only after auth-js has
    // returned from any auth-state callback. Foreground recovery is separately
    // single-flighted by dataLifecycle; startup has exactly this one caller.
    withDeadline(supabase.auth.getSession(), 'Initial session').then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setSessionValidated(true)
      if (!data.session) {
        setProfile(null); setFamilyMembers([]); setSelectedMember(null); setProfileStatus('unknown')
        clearAllCaches()
      }
    }).catch(() => {
      if (!mounted) return
      setSessionValidated(true)
      setLoading(false)
    })

    // Google OAuth on native returns via NATIVE_OAUTH_REDIRECT instead of a
    // web page load - Capacitor delivers that as an appUrlOpen event carrying
    // the full redirect URL (implicit flow: tokens are in the URL fragment,
    // matching this client's flowType - see lib/supabase.js).
    const handleOAuthRedirect = ({ url }) => {
      if (!url?.startsWith(NATIVE_OAUTH_REDIRECT)) return
      const params = new URLSearchParams(url.split('#')[1] ?? '')
      const access_token = params.get('access_token')
      const refresh_token = params.get('refresh_token')
      if (access_token && refresh_token) {
        supabase.auth.setSession({ access_token, refresh_token }).catch(() => {})
      }
    }
    let removeUrlListener
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/app').then(({ App }) => {
        App.addListener('appUrlOpen', handleOAuthRedirect).then((handle) => { removeUrlListener = handle.remove })
      })
    }

    return () => {
      mounted = false
      subscription.unsubscribe()
      removeUrlListener?.()
    }
  }, [])

  useEffect(() => {
    if (!sessionValidated || dataLifecycle.status !== 'ready') return
    if (!session) {
      setLoading(false)
      return
    }
    let ignore = false
    loadProfile(session).catch(() => {}).finally(() => {
      if (!ignore) setLoading(false)
    })
    return () => { ignore = true }
  }, [sessionValidated, session, dataLifecycle.status, dataLifecycle.generation, loadProfile])

  const signInGoogle = () =>
    supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: Capacitor.isNativePlatform() ? NATIVE_OAUTH_REDIRECT : window.location.origin },
    })

  // iPhone only (the button is hidden elsewhere). See utils/appleAuth.js.
  const signInApple = () => signInWithApple(supabase)

  const signInEmail = (email, password, captchaToken) =>
    supabase.auth.signInWithPassword({ email, password, options: { captchaToken } })
  const signUpEmail = (email, password, captchaToken) =>
    supabase.auth.signUp({ email, password, options: { captchaToken } })
  // Clear our own cache eagerly rather than waiting on onAuthStateChange's
  // SIGNED_OUT branch - avoids a window where a fast subsequent reload (or a
  // different user signing in on a shared device) could still read stale data.
  // AI-DEV NOTE: Release this device's push row and local reminders BEFORE
  // auth.signOut() (the delete needs the still-valid session under RLS), so the
  // next account on a shared device doesn't receive this account's reminders.
  // Capped and best-effort: sign-out must never hang offline - the
  // push_subscriptions_single_owner trigger is the real guarantee.
  // scope 'local' ends only this device's session (Sreeni, 2026-12-28);
  // supabase-js defaults to 'global', which signs out every device.
  const signOut = async () => {
    clearAllCaches()
    const userId = session?.user?.id
    await withDeadline(Promise.allSettled([
      cancelAllReminders(),
      releaseFCMToken(),
      userId && !Capacitor.isNativePlatform() ? releaseWebPushEndpoint(userId) : null,
    ]), 'Sign-out cleanup', 3000).catch(() => {})
    return supabase.auth.signOut({ scope: 'local' })
  }

  // Recovery: email a reset link that returns to /reset, then set the new password.
  const resetPassword = (email, captchaToken) =>
    supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${import.meta.env.VITE_APP_URL ?? window.location.origin}/reset`,
      captchaToken,
    })
  const updatePassword = (password) => supabase.auth.updateUser({ password })

  // AI-DEV NOTE: onboarding runs several writes in a row, so a retry after a
  // partial failure must be safe. Sandhyavandhanam is (re)ensured, never
  // silently skipped: a duplicate means it is already there; any other
  // failure is surfaced so the user can retry instead of being left without it.
  const ensureSandhya = async (familyMemberId) => {
    const sandhya = unwrap(await supabase.from('practices')
      .select('id').eq('is_sandhyavandhanam', true).single())
    const { error } = await supabase.from('user_practices').insert({
      owner_id: session.user.id, family_member_id: familyMemberId, practice_id: sandhya.id,
    })
    // The only unique key this insert can hit besides its random id is
    // (owner, member, practice) - so 23505 means Sandhya is already tracked.
    if (error && error.code !== '23505') throw error
  }

  // Onboarding: create the profile row (RLS: id must equal auth.uid()).
  const createProfile = async ({ displayName, gender, isMarried, panchangamTradition, referralCode }) => {
    const { error } = await supabase.from('profiles').insert({
      id: session.user.id, display_name: displayName, gender,
      is_married: gender === 'male' ? !!isMarried : false,
      panchangam_tradition: panchangamTradition ?? 'tamil',
    })
    if (error) {
      // A retry after a partial failure: the row is keyed by this user's own id,
      // so a unique violation means our earlier attempt already created it -
      // confirm it is really there, then finish the remaining steps.
      if (error.code !== '23505') throw error
      const existing = unwrap(await supabase.from('profiles').select('id').eq('id', session.user.id).maybeSingle())
      if (!existing) throw error
    }
    if (referralCode) {
      // AI-DEV NOTE: Protected referral call site. See AGENTS.md "Referrals" -
      // apply_referral owns the reward/rate-limit logic server-side; do not
      // change this call or add client-side reward logic without Sreeni's
      // explicit instruction.
      // best-effort: an invalid code must not block signup
      try {
        await supabase.rpc('apply_referral', { p_code: referralCode })
      } catch {
        // ignore - invalid/self referral, etc.
      }
    }
    // Sandhyavandhanam is the constant practice for male users
    if (gender === 'male') await ensureSandhya(null)
    track('onboarding_complete', { gender, referred: !!referralCode })
    await loadProfile(session)
    setJustOnboarded(true)
    // Lets GuidedTour know this account just onboarded in this browser
    // session, since justOnboarded itself gets cleared by App.jsx's Gate
    // before the Today page ever mounts (see GuidedTour.jsx).
    try { sessionStorage.setItem('nk_onboarded_session', '1') } catch { /* private mode */ }
  }

  const updateProfile = async (fields) => {
    const { error } = await supabase.from('profiles').update(fields).eq('id', session.user.id)
    if (error) throw error
    invalidateLeaderboard()
    await loadProfile(session)
  }

  const addFamilyMember = async ({ name, gender, upanayanamDone, balaSabhaOptIn }) => {
    const { data, error } = await supabase.from('family_members').insert({
      parent_id: session.user.id, name, gender,
      upanayanam_done: gender === 'male' ? upanayanamDone : false,
      bala_sabha_opt_in: balaSabhaOptIn,
    }).select().single()
    if (error) throw error
    // AI-DEV NOTE: the child row exists from here on and re-submitting would
    // add a second child, so EVERY later failure is reported as a partial
    // success (callers close the form) - never as a plain retryable error.
    const partialFailure = async (message) => {
      invalidateLeaderboard()
      await loadProfile(session).catch(() => {})
      const partial = new Error(message)
      partial.userFacing = true
      partial.partial = true
      throw partial
    }
    // Boys with upanayanam done get Sandhyavandhanam automatically.
    if (gender === 'male' && upanayanamDone) {
      try {
        await ensureSandhya(data.id)
      } catch {
        await partialFailure(`${name} was added, but Sandhyavandhanam could not be added. Add it from Today.`)
      }
    }
    invalidateLeaderboard()
    try {
      await loadProfile(session)
    } catch {
      await partialFailure(`${name} was added, but the list could not refresh. Reopen Profile to see them.`)
    }
    return data
  }

  const removeFamilyMember = async (id) => {
    const { error } = await supabase.from('family_members').delete().eq('id', id)
    if (error) throw error
    if (selectedMember?.id === id) setSelectedMember(null)
    invalidateLeaderboard()
    await loadProfile(session)
  }

  // Deletes the auth user, which cascades to the profile and all owned rows
  // (family_members, user_practices, logs, referrals). Removes the identity
  // itself, not just the profile row. Then sign out.
  // AI-DEV NOTE: Apple users first get their Apple tokens revoked (TN3194,
  // authorized by Sreeni 2026-11-22). Closing Apple's sheet throws
  // AppleSignInCanceled and nothing is deleted; a failed revoke still deletes
  // and leaves AuthPage a note to remove the app in iPhone Settings.
  // delete_account itself is unchanged. If the revoke succeeds but delete_account
  // then fails, the error shows and a retry works: Apple keeps the same user id,
  // so signing in with Apple again still reaches this same account.
  const deleteAccount = async () => {
    const apple = await revokeAppleBeforeDelete(supabase, session?.user)
    const { error } = await supabase.rpc('delete_account')
    if (error) throw error
    if (apple === 'manual') {
      try { sessionStorage.setItem(APPLE_NOTE_KEY, APPLE_MANUAL_REVOKE_NOTE) } catch { /* private mode */ }
    }
    await signOut()
  }

  const value = {
    session, profile, profileStatus, familyMembers, selectedMember, setSelectedMember, loading,
    signInGoogle, signInApple, signInEmail, signUpEmail, signOut, resetPassword, updatePassword,
    createProfile, updateProfile, addFamilyMember, removeFamilyMember, deleteAccount,
    // called by TodayPage after every mark (incl. yesterday Sandhya)
    refresh: () => { if (!session) return; invalidateLeaderboard(); return loadProfile(session) },
    justOnboarded, clearJustOnboarded, dataStatus: dataLifecycle.status,
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
