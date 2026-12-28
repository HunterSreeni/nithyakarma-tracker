import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import axe from 'axe-core'

const h = vi.hoisted(() => ({ store: {}, track: vi.fn() }))
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }) => ({ value: h.store[key] ?? null }),
    set: async ({ key, value }) => { h.store[key] = value },
    remove: async ({ key }) => { delete h.store[key] },
  },
}))
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    session: { user: { id: 'u1' } },
    profile: { display_name: 'Sreeni' },
    familyMembers: [{ id: 'f1', name: 'Meera' }],
  }),
}))
vi.mock('../../utils/analytics', () => ({ track: (...a) => h.track(...a) }))
// The download card asks the server for the allowance; keep these tests offline.
vi.mock('../../lib/jadhagam/download', () => ({
  downloadStatus: async () => ({ ad_free: false, free_left: 1, video_credits: 0, next_free: '2026-12-01' }),
  claimDownload: vi.fn(), startReward: vi.fn(), waitForVideoCredit: vi.fn(), canDownloadNow: () => true,
}))

import BirthChartPage from '../BirthChartPage'
import { birthDetailsToUtc as toUtc, formatBirthDate } from '../../lib/jadhagam/time'
import { solarDate } from '../../lib/jadhagam/panchangam'
import { RASIS } from '../../lib/jadhagam/chart'

const place = { name: 'Thrissur', state: 'Kerala', lat: 10.517, lon: 76.217, tz: 'Asia/Kolkata' }
const saved = { id: 'c1', name: 'Sreeni', relation: 'self', familyMemberId: null, tradition: 'tamil', date: '1981-02-10', hour12: 9, minute: 15, ampm: 'AM', place, offsetOverride: '' }
const store = (charts) => { h.store['birth-charts:u1'] = JSON.stringify(charts) }
const stored = () => JSON.parse(h.store['birth-charts:u1'] ?? '[]')
const renderAt = (path = '/birth-chart') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/birth-chart/*" element={<BirthChartPage />} /></Routes>
  </MemoryRouter>,
)

async function fillBirth({ placeQuery = 'thriss' } = {}) {
  fireEvent.change(await screen.findByLabelText('Date of birth'), { target: { value: '1981-02-10' } })
  fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '9' } })
  fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '15' } })
  fireEvent.change(screen.getByLabelText('Place of birth (India)'), { target: { value: placeQuery } })
  fireEvent.click(await screen.findByRole('option', { name: /Thrissur/ }))
}

beforeEach(() => { h.store = {}; h.track = vi.fn(); window.scrollTo = vi.fn() })

describe('BirthChartPage', () => {
  it('opens the form for a first chart, prefilled as the account owner', async () => {
    renderAt()
    expect(await screen.findByLabelText('Name')).toHaveValue('Sreeni')
    expect(screen.getByRole('button', { name: 'Me' })).toHaveAttribute('aria-pressed', 'true')
    expect(h.track).not.toHaveBeenCalled()
  })

  it('validates, saves on this phone and shows the chart with tabs', async () => {
    renderAt('/birth-chart/new')
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Make chart' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sreeni' } })
    fireEvent.click(screen.getByRole('button', { name: 'Make chart' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the date of birth.')

    await fillBirth()
    // A Kerala birth place suggests the Kerala tradition.
    expect(screen.getByRole('button', { name: 'Kerala (Malayalam)' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Make chart' }))

    expect(await screen.findByRole('heading', { name: 'Sreeni' })).toBeInTheDocument()
    expect(screen.getByText(/10 Feb 1981, 9:15 AM - Thrissur \(UTC\+05:30\)/)).toBeInTheDocument()
    expect(screen.getByLabelText('Rasi chart')).toBeInTheDocument()
    expect(screen.getByLabelText('Amsam chart')).toBeInTheDocument()
    expect(stored()).toHaveLength(1)
    expect(stored()[0]).toMatchObject({ name: 'Sreeni', relation: 'self', tradition: 'kerala', date: '1981-02-10', hour12: 9, minute: 15, ampm: 'AM' })
    // Analytics gets the event name only, never birth details.
    expect(h.track).toHaveBeenCalledWith('birth_chart_viewed')
    expect(h.track.mock.calls.every((c) => c.length === 1)).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Planets' }))
    expect(screen.getAllByText('House')).toHaveLength(10) // lagna + 9 grahas
    fireEvent.click(screen.getByRole('button', { name: 'Panchangam' }))
    expect(screen.getByText('Star lord')).toBeInTheDocument()
    // Kerala chart: Kollam year and Malayalam month.
    expect(screen.getByText('Kollam year')).toBeInTheDocument()
    expect(screen.getByText('Malayalam month, date')).toBeInTheDocument()
    expect(screen.getByText(/^\d+ nazhigai \d+ vinadi$/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dasa' }))
    expect(screen.getByText(/Dasa balance at birth/)).toBeInTheDocument()
  })

  it('keeps a tradition the user picked even after choosing a place', async () => {
    renderAt('/birth-chart/new')
    fireEvent.click(await screen.findByRole('button', { name: 'Tamil' }))
    await fillBirth()
    expect(screen.getByRole('button', { name: 'Tamil' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('lists saved charts and adds a family member chart', async () => {
    store([saved])
    renderAt()
    const item = await screen.findByRole('link', { name: /Sreeni/ })
    expect(item).toHaveTextContent('(You)')
    expect(item).toHaveTextContent(/rasi - .* lagna/)

    fireEvent.click(screen.getByRole('link', { name: /New chart/ }))
    // Not the first chart, so it is not preselected as the owner's.
    expect(await screen.findByLabelText('Name')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Meera' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Meera')
    await fillBirth()
    fireEvent.click(screen.getByRole('button', { name: 'Make chart' }))
    expect(await screen.findByRole('heading', { name: 'Meera' })).toBeInTheDocument()
    // Each chart screen opens at the top.
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
    expect(stored().map((c) => [c.name, c.relation, c.familyMemberId])).toEqual([['Sreeni', 'self', null], ['Meera', 'family', 'f1']])
  })

  it('switches the chart labels between Tamil and English', async () => {
    store([saved])
    renderAt('/birth-chart/c1')
    const grid = await screen.findByLabelText('Rasi chart')
    expect(within(grid).getByText('ராசி')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(within(screen.getByLabelText('Rasi chart')).getByText('Rasi')).toBeInTheDocument()
    expect(within(screen.getByLabelText('Rasi chart')).getByText('La')).toBeInTheDocument()
  })

  it('shows the Tamil year and month for a Tamil chart', async () => {
    store([saved])
    renderAt('/birth-chart/c1?tab=panchangam')
    expect(await screen.findByText('Tamil year')).toBeInTheDocument()
    expect(screen.getByText('Tamil month, date')).toBeInTheDocument()
    expect(screen.getByText('Weekday')).toBeInTheDocument()
  })

  it('shows the transits and today below the charts', async () => {
    store([saved])
    renderAt('/birth-chart/c1')
    const also = await screen.findByRole('region', { name: 'Also now' })
    for (const label of ['Saturn', 'Jupiter', 'Chandrashtamam', 'Star birthday', 'Age', 'Today', 'Tithi', 'Star']) {
      expect(within(also).getByText(label)).toBeInTheDocument()
    }
    expect(within(also).getAllByRole('listitem')).toHaveLength(3) // three chandrashtamam spells
  })

  it('opens a Kerala chart in Malayalam, with Malayalam script on every tab', async () => {
    store([{ ...saved, tradition: 'kerala' }])
    renderAt('/birth-chart/c1')
    const grid = await screen.findByLabelText('Rasi chart')
    expect(within(grid).getByText('രാശി')).toBeInTheDocument()
    expect(within(grid).getByText('മേടം')).toBeInTheDocument()
    expect(within(grid).getByText('ല')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'മലയാളം' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Panchangam' }))
    expect(screen.getByText(/^Shukla \(ശുക്ലപക്ഷം\)$|^Krishna \(കൃഷ്ണപക്ഷം\)$/)).toBeInTheDocument()
    // Thrissur, 10 Feb 1981 9:15 AM: the Kerala (aparahna) month and date, in both scripts.
    const m = solarDate('1981-02-10', place, 'kerala')
    expect(m).toEqual({ month: 9, day: 28 })
    expect(screen.getByText(`Makaram 28 (${RASIS[9].ml} 28)`)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Planets' }))
    expect(screen.getByText('ചന്ദ്രൻ')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dasa' }))
    expect(screen.getAllByText('ചന്ദ്രൻ').length).toBeGreaterThan(0)
    expect(screen.queryByText('சந்திரன்')).not.toBeInTheDocument() // no Tamil on a Kerala chart
  })

  it('keeps the full disclaimer one tap away', async () => {
    store([saved])
    renderAt('/birth-chart/c1')
    expect(await screen.findByText('Calculated, not a prediction.')).toBeInTheDocument()
    expect(screen.queryByText('ASTROLOGY IS NOT SCIENCE')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Read more' }))
    expect(screen.getByText('ASTROLOGY IS NOT SCIENCE')).toBeInTheDocument()
  })

  it('edits a chart, then deletes it after a confirmation', async () => {
    store([saved, { ...saved, id: 'c2', name: 'Meera' }])
    renderAt('/birth-chart/c1/edit')
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Sreenivasan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save chart' }))
    expect(await screen.findByRole('heading', { name: 'Sreenivasan' })).toBeInTheDocument()
    expect(stored().map((c) => c.name)).toEqual(['Sreenivasan', 'Meera'])

    fireEvent.click(screen.getByRole('link', { name: 'Edit' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this chart' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete it from this phone' }))
    await waitFor(() => expect(stored().map((c) => c.id)).toEqual(['c2']))
    expect(await screen.findByRole('link', { name: /Meera/ })).toBeInTheDocument()
  })

  it('rejects an impossible time offset', async () => {
    renderAt('/birth-chart/new')
    await fillBirth()
    fireEvent.change(screen.getByLabelText('UTC offset, for example +05:30'), { target: { value: '+99:99' } })
    fireEvent.click(screen.getByRole('button', { name: 'Make chart' }))
    expect(screen.getByRole('alert')).toHaveTextContent('between -12:00 and +14:00')
    expect(h.store['birth-charts:u1']).toBeUndefined()
  })

  it('sends an unknown chart id back to the list', async () => {
    store([saved])
    renderAt('/birth-chart/nope')
    expect(await screen.findByRole('link', { name: /Sreeni/ })).toBeInTheDocument()
  })
})

describe('running dasa', () => {
  // The dasa and bhukti dates of this birth match an independent calculator (kundligpt.com, 2026-12-28).
  const palakkad = { name: 'Palakkad', state: 'Kerala', lat: 10.7732, lon: 76.6537, tz: 'Asia/Kolkata' }
  const sample = { ...saved, tradition: 'kerala', date: '1990-08-14', hour12: 6, minute: 20, place: palakkad }
  const at = (iso) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }
  afterEach(() => { vi.useRealTimers() })

  it('gives the dasa, bhukti and antaram their own end dates', async () => {
    at('2026-12-28T08:00:00Z')
    store([sample])
    renderAt('/birth-chart/c1')
    const run = await screen.findByRole('region', { name: 'Running dasa' })
    expect(run).toHaveTextContent(/Rahu രാഹു\s*Until February 2029/)
    expect(run).toHaveTextContent(/Bhukti\s*Moon ചന്ദ്രൻ\s*Until 29 Jan 2028/)
    expect(run).toHaveTextContent(/Antaram\s*Rahu രാഹു\s*Until 6 Jan 2027/)
    expect(run).toHaveTextContent('Next antaram: Jupiter, from 6 Jan 2027')
    fireEvent.click(within(run).getByRole('button', { name: 'See all dasa periods' }))
    expect(screen.getByRole('button', { name: 'Dasa' })).toHaveAttribute('aria-current', 'page')
  })

  it('names the next bhukti, then the next dasa, once the antarams run out', async () => {
    store([sample])
    at('2028-01-10T08:00:00Z')
    const bhukti = renderAt('/birth-chart/c1')
    expect(await screen.findByText(/^Next bhukti:/)).toHaveTextContent('Mars, from 29 Jan 2028')
    bhukti.unmount()
    at('2029-02-10T08:00:00Z')
    renderAt('/birth-chart/c1')
    expect(await screen.findByText(/^Next dasa:/)).toHaveTextContent(/Jupiter, from \d+ Feb 2029/)
  })

  it('folds finished periods and opens any dasa down to its antarams', async () => {
    at('2026-12-28T08:00:00Z')
    store([sample])
    renderAt('/birth-chart/c1?tab=dasa')
    expect(await screen.findByRole('heading', { name: 'Antarams in Moon bhukti' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^2 finished antarams/ })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: /^7 finished bhuktis/ }))
    expect(screen.getByRole('list', { name: 'Finished bhuktis' }).children).toHaveLength(7)
    fireEvent.click(screen.getByRole('button', { name: /^Jupiter വ്യാഴം\s*Feb 2029 to Feb 2045/ }))
    const bhuktis = screen.getByRole('list', { name: 'Bhuktis of Jupiter dasa' })
    expect(bhuktis.children).toHaveLength(9)
    fireEvent.click(within(bhuktis).getByRole('button', { name: /^Saturn/ }))
    expect(within(bhuktis).getByRole('list', { name: 'Antarams of Saturn bhukti' }).children).toHaveLength(9)
    expect(screen.getByText(/Dasa balance at birth/)).toHaveTextContent('Sun 3y 6m 3d')
  })

  it('leaves the running card out when the 120-year cycle is over', async () => {
    at('2026-12-28T08:00:00Z')
    store([{ ...sample, date: '1900-01-05' }])
    renderAt('/birth-chart/c1?tab=dasa')
    expect(await screen.findByRole('heading', { name: 'All dasas' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Running dasa' })).not.toBeInTheDocument()
  })
})

describe('helpers', () => {
  it('formats the birth date from the string, not a time zone', () => {
    expect(formatBirthDate('1994-03-05')).toBe('5 Mar 1994')
    expect(formatBirthDate('2000-12-31')).toBe('31 Dec 2000')
  })

  it('reads 12-hour time, including 12 AM and 12 PM', () => {
    expect(toUtc({ ...saved, hour12: 12, minute: 0, ampm: 'AM' }).toISOString()).toBe('1981-02-09T18:30:00.000Z')
    expect(toUtc({ ...saved, hour12: 12, minute: 0, ampm: 'PM' }).toISOString()).toBe('1981-02-10T06:30:00.000Z')
    expect(toUtc({ ...saved, hour12: 3, minute: 5, ampm: 'PM' }).toISOString()).toBe('1981-02-10T09:35:00.000Z')
  })

  it('applies a recorded offset instead of the zone rule', () => {
    expect(toUtc({ ...saved, offsetOverride: '+06:30' }).toISOString()).toBe('1981-02-10T02:45:00.000Z')
    expect(toUtc({ ...saved, offsetOverride: '-01:00' }).toISOString()).toBe('1981-02-10T10:15:00.000Z')
  })
})

describe('BirthChartPage accessibility (axe, serious/critical)', () => {
  // Contrast needs a real browser; region is covered by Layout's <main> in the app.
  const CONFIG = { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }
  const serious = async (el) => (await axe.run(el, CONFIG)).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)

  it('has no serious violations on the form, the list or the chart', async () => {
    const form = renderAt('/birth-chart/new')
    await screen.findByLabelText('Date of birth')
    expect(await serious(form.container)).toEqual([])
    form.unmount()

    store([saved])
    const list = renderAt()
    await screen.findByRole('link', { name: /Sreeni/ })
    expect(await serious(list.container)).toEqual([])
    list.unmount()

    const chart = renderAt('/birth-chart/c1')
    await screen.findByLabelText('Rasi chart')
    for (const tab of ['Chart', 'Panchangam', 'Planets', 'Dasa']) {
      fireEvent.click(screen.getByRole('button', { name: tab }))
      expect(await serious(chart.container)).toEqual([])
    }
  })
})

describe('birth place search', () => {
  const hit = (over) => ({ name: 'Alathur', result_type: 'city', county: 'Alathur', state_district: 'Palakkad', state: 'Kerala', lat: 10.6459, lon: 76.5436, ...over })
  const type = async (text) => fireEvent.change(await screen.findByLabelText('Place of birth (India)'), { target: { value: text } })
  beforeEach(() => { vi.stubEnv('VITE_GEOAPIFY_KEY', 'k'); vi.stubGlobal('fetch', vi.fn()) })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  const answer = (...results) => fetch.mockResolvedValue({ ok: true, json: async () => ({ results }) })

  it('sends only the typed place, shows the district and saves the picked village', async () => {
    answer(hit(), hit({ result_type: 'county' }), hit({ name: 'Kerala', result_type: 'state' }))
    renderAt('/birth-chart/new')
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Secret Name' } })
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1981-02-10' } })
    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '9' } })
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '15' } })
    await type('Alathur Kerala')
    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('AlathurPalakkad, Kerala')
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = new URL(fetch.mock.calls[0][0])
    expect(Object.fromEntries(url.searchParams)).toEqual({ text: 'Alathur Kerala', type: 'locality', filter: 'countrycode:in', format: 'json', lang: 'en', limit: '10', apiKey: 'k' })

    fireEvent.click(options[0])
    expect(screen.getByRole('button', { name: 'Kerala (Malayalam)' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Make chart' }))
    expect(await screen.findByRole('heading', { name: 'Secret Name' })).toBeInTheDocument()
    expect(stored()[0].place).toEqual({ name: 'Alathur', area: 'Palakkad', state: 'Kerala', lat: 10.6459, lon: 76.5436, tz: 'Asia/Kolkata' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['there is no internet', () => fetch.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['the daily limit is reached', () => fetch.mockResolvedValue({ ok: false, status: 429 })],
  ])('uses the built-in list and says so when %s', async (_, fail) => {
    fail()
    renderAt('/birth-chart/new')
    await type('thriss')
    expect(await screen.findByRole('option', { name: /Thrissur/ })).toBeInTheDocument()
    expect(screen.getByText(/only bigger towns are listed/)).toBeInTheDocument()
  })

  it('offers the PIN code area when no town is listed for it', async () => {
    answer({ result_type: 'postcode', postcode: '678594', county: 'Palakkad', state: 'Kerala', lat: 10.9, lon: 76.5 })
    renderAt('/birth-chart/new')
    await type('678594')
    expect(await screen.findByRole('option', { name: /PIN 678594/ })).toHaveTextContent('Palakkad, Kerala')
  })

  it('says when nothing matches', async () => {
    answer()
    renderAt('/birth-chart/new')
    await type('zzzzqq')
    expect(await screen.findByText(/No match/)).toBeInTheDocument()
    expect(screen.queryByRole('option')).toBeNull()
  })

  it('ignores a slow answer to an earlier search', async () => {
    let first
    fetch.mockImplementationOnce(() => new Promise((r) => { first = r }))
    renderAt('/birth-chart/new')
    await type('alat')
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    fetch.mockResolvedValue({ ok: true, json: async () => ({ results: [hit({ name: 'Nurani' })] }) })
    await type('nurani')
    await screen.findByRole('option', { name: /Nurani/ })
    first({ ok: true, json: async () => ({ results: [hit()] }) })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByRole('option', { name: /Nurani/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Alathur/ })).toBeNull()
  })

  it('does not search again when a saved chart is opened for editing', async () => {
    store([saved])
    renderAt('/birth-chart/c1/edit')
    expect(await screen.findByLabelText('Place of birth (India)')).toHaveValue('Thrissur')
    await new Promise((r) => setTimeout(r, 500))
    expect(fetch).not.toHaveBeenCalled()
  })
})
