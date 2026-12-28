// Birth-place search in India: Geoapify online (towns and villages, old names,
// loose spellings), with a bundled list of bigger towns (GeoNames, CC BY 4.0) when
// there is no internet or Geoapify fails.
// AI-DEV NOTE: v1 covers India only (all Asia/Kolkata); births abroad are v1.1.
// Only the typed place text may go to Geoapify, never a name, date or time: the
// privacy policy and the form promise that. sentry.js drops these requests too.
import data from './places-in.json'

export const PLACES_ATTRIBUTION = `Geoapify, © OpenStreetMap contributors; ${data.source}`
export const INDIA_TZ = 'Asia/Kolkata'

// Default calendar tradition for a birth place. The user can always change it:
// a Kerala family living in Chennai still keeps a Kerala jathakam.
export const traditionForPlace = (place) => (place?.state === 'Kerala' ? 'kerala' : 'tamil')

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
const index = data.places.map(([name, state, lat, lon]) => ({ name, state: data.states[state] || '', lat, lon, key: fold(name) }))

// Bundled list. Prefix matches first, then matches inside the name; each keeps population order.
export function searchPlaces(query, limit = 8) {
  const q = fold(query || '')
  if (q.length < 2) return []
  const starts = [], inside = []
  for (const p of index) {
    if (p.key.startsWith(q)) starts.push(p)
    else if (p.key.includes(q)) inside.push(p)
    if (starts.length >= limit) break
  }
  return starts.concat(inside).slice(0, limit).map((p) => ({ name: p.name, state: p.state, lat: p.lat, lon: p.lon, tz: INDIA_TZ }))
}

const TIMEOUT_MS = 6000
const PLACE_TYPES = ['city', 'suburb', 'district', 'county']

// Geoapify's county is the taluk when state_district is present, else the district.
function toPlace(r) {
  const district = (r.state_district || r.county || '').replace(/ district$/i, '')
  const area = [r.result_type === 'suburb' ? r.city : '', district].filter((v, i, all) => v && v !== r.name && all.indexOf(v) === i).join(', ')
  return { name: r.name, area, state: r.state || '', lat: r.lat, lon: r.lon, tz: INDIA_TZ }
}

async function searchOnline(query, key, signal) {
  const params = new URLSearchParams({ text: query, type: 'locality', filter: 'countrycode:in', format: 'json', lang: 'en', limit: '10', apiKey: key })
  const res = await fetch(`https://api.geoapify.com/v1/geocode/autocomplete?${params}`, { signal })
  if (!res.ok) throw new Error(`place search ${res.status}`)
  const { results } = await res.json()
  // Some PIN codes come back with no town, only the PIN area itself.
  const pin = results.find((r) => r.result_type === 'postcode' && r.postcode && Number.isFinite(r.lat) && Number.isFinite(r.lon))
  const usable = results.filter((r) => r.name && PLACE_TYPES.includes(r.result_type) && Number.isFinite(r.lat) && Number.isFinite(r.lon))
  if (!usable.length) return pin ? [toPlace({ ...pin, name: `PIN ${pin.postcode}` })] : []
  // A town and its taluk often share a name: list the town, whichever came first.
  const towns = new Set(usable.filter((r) => r.result_type !== 'county').map((r) => `${r.name}|${r.state}`))
  const seen = new Set()
  return usable
    .filter((r) => r.result_type !== 'county' || !towns.has(`${r.name}|${r.state}`))
    .map(toPlace)
    .filter((p) => { const k = `${p.name}|${p.area}|${p.state}`; return !seen.has(k) && seen.add(k) })
    .slice(0, 8)
}

// Never throws. limited: true when only the bundled list could be searched.
export async function findPlaces(query, signal) {
  const key = import.meta.env.VITE_GEOAPIFY_KEY
  const q = query.trim()
  let limited = !key
  if (key && q.length >= 3) {
    // AbortSignal.timeout/any are too new for the old WebViews we support.
    const ctrl = new AbortController()
    const stop = () => ctrl.abort()
    const timer = setTimeout(stop, TIMEOUT_MS)
    signal?.addEventListener('abort', stop)
    try {
      const results = await searchOnline(q, key, ctrl.signal)
      if (results.length) return { results, limited: false }
    } catch {
      limited = true
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }
  return { results: searchPlaces(q), limited }
}
