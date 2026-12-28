import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, ChevronDown } from 'lucide-react'
import { buildChart, RASIS, NAKSHATRAS, GRAHAS, RASI_LORDS, NAK_SPAN, formatDeg } from '../../lib/jadhagam/chart'
import { dasaTimeline, currentPeriod, formatYears, DASA_LORDS } from '../../lib/jadhagam/dasa'
import { birthDetailsToUtc as toUtc, offsetAt, utcOffsetLabel, formatBirthDate } from '../../lib/jadhagam/time'
import { PLACES_ATTRIBUTION } from '../../lib/jadhagam/places'
import { birthPanchangam, tithiYogaKarana, localDate, WEEKDAYS, TAMIL_MONTHS, MALAYALAM_MONTHS } from '../../lib/jadhagam/panchangam'
import { antarams, saturnNow, jupiterNow, chandrashtamam, nextStarBirthday, ageOn } from '../../lib/jadhagam/now'
import { siderealLon } from '../../lib/jadhagam/astro'
import DownloadCard from './DownloadCard'

const GRAHA = Object.fromEntries(GRAHAS.map((g) => [g.key, g]))
// English plus the script of the chart's tradition: Malayalam for Kerala, Tamil otherwise.
const bothFor = (tradition) => (x) => `${x.en} (${tradition === 'kerala' ? x.ml : x.ta})`
const nativeFor = (tradition) => (x) => (tradition === 'kerala' ? x.ml : x.ta)
const monthYear = (ms) => new Date(ms).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const monthYearLong = (ms) => new Date(ms).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })

// South Indian chart: the signs stay fixed round the edge, Meenam top-left.
// [row, column] on a 4x4 grid for Mesham..Meenam; the middle 2x2 holds the title.
const CELL = [[1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [3, 1], [2, 1], [1, 1]]

const TABS = [
  { id: 'chart', label: 'Chart' },
  { id: 'panchangam', label: 'Panchangam' },
  { id: 'planets', label: 'Planets' },
  { id: 'dasa', label: 'Dasa' },
]

// AI-DEV NOTE: label languages for the chart grid. The Malayalam names were checked
// by Sreeni on 2026-11-18; Kerala charts open in Malayalam, the rest in Tamil.
const LANGS = [{ id: 'en', label: 'English' }, { id: 'ta', label: 'தமிழ்' }, { id: 'ml', label: 'മലയാളം' }]
const L = {
  en: { rasi: 'Rasi', amsam: 'Amsam', rasiChart: 'Rasi chart', amsamChart: 'Amsam (navamsa) chart', legend: 'La marks the lagna. (R) = vakra (retrograde).', vakra: '(R)', rasiName: (r) => r.en, graha: (g) => g.abbr },
  ml: { rasi: 'രാശി', amsam: 'നവാംശം', rasiChart: 'രാശിചക്രം', amsamChart: 'നവാംശകം', legend: 'ല = ലഗ്നം. (വ) = വക്രം.', vakra: '(വ)', rasiName: (r) => r.ml, graha: (g) => g.mlShort },
  ta: { rasi: 'ராசி', amsam: 'அம்சம்', rasiChart: 'ராசி கட்டம்', amsamChart: 'அம்சம் கட்டம்', legend: 'ல = லக்னம். (வ) = வக்கிரம்.', vakra: '(வ)', rasiName: (r) => r.ta, graha: (g) => g.short },
}

export function Disclaimer() {
  return (
    <div className="bc-disclaimer" role="note">
      <strong>ASTROLOGY IS NOT SCIENCE</strong>
      <p>
        This chart is not a fact and not a prediction of your future. It is calculated from the
        birth date, time and place you entered, using the astronomy-engine ephemeris, the Lahiri
        ayanamsa and Vimshottari dasa rules. Traditions differ, and your family astrologer may use
        other methods. Do not make marriage, health, money or legal decisions based on it.
      </p>
    </div>
  )
}

// One line by default, the full disclaimer a tap away.
export function DisclaimerLine() {
  const [open, setOpen] = useState(false)
  return (
    <div className="bc-disclaimer-line">
      <div className="bc-disclaimer-row">
        <span>Calculated, not a prediction.</span>
        <button type="button" className="bc-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Read more'}</button>
      </div>
      {open && <Disclaimer />}
    </div>
  )
}

export function RasiGrid({ title, caption, grahas, field, lang }) {
  const t = L[lang]
  const byRasi = Array.from({ length: 12 }, () => [])
  for (const g of grahas) byRasi[g[field]].push(g)
  return (
    <figure className="bc-grid" aria-label={title}>
      {RASIS.map((r, i) => (
        <div key={r.en} className="bc-cell" style={{ gridRow: CELL[i][0], gridColumn: CELL[i][1] }}>
          <span className="bc-sr">{`${r.en}: ${byRasi[i].length ? byRasi[i].map((g) => g.en + (g.vakra ? ' (retrograde)' : '')).join(', ') : 'empty'}`}</span>
          <span className="bc-cell-rasi" aria-hidden="true">{t.rasiName(r)}</span>
          <span className="bc-cell-grahas" aria-hidden="true">
            {byRasi[i].map((g) => <span key={g.key} className={g.key === 'Lagna' ? 'bc-lagna' : undefined}>{t.graha(g)}{g.vakra ? t.vakra : ''}</span>)}
          </span>
        </div>
      ))}
      <figcaption className="bc-grid-title">{caption}</figcaption>
    </figure>
  )
}

const ORD = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`
const dayFmt = (ms, tz) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz })
const dayTimeFmt = (ms, tz) => new Date(ms).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz })
const isoFmt = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

// Planet name in English plus the script of the chart's tradition.
function Graha({ lord, tradition }) {
  return <>{GRAHA[lord].en} <span className="bc-native">{nativeFor(tradition)(GRAHA[lord])}</span></>
}

// The dasa, bhukti and antaram running at nowMs, and the period that follows.
function runningPeriods(timeline, nowMs) {
  const period = currentPeriod(timeline, nowMs)
  if (!period) return null
  // Summed dates can end a rounding error before the parent does; the last one runs then.
  const { md, bhukti = md.bhuktis[8] } = period
  const subs = antarams(bhukti)
  const antaram = subs.find((a) => nowMs >= a.start && nowMs < a.end) ?? subs[8]
  const after = (list, x) => list[list.indexOf(x) + 1]
  const next = [['antaram', after(subs, antaram)], ['bhukti', after(md.bhuktis, bhukti)], ['dasa', after(timeline.periods, md)]].find(([, x]) => x)
  return { md, bhukti, antaram, next }
}

// AI-DEV NOTE: each level carries its own end date. The old banner put the bhukti's
// dates under "Rahu dasa, Moon bhukti", which read as the dasa ending with the
// bhukti (Sreeni, 2026-12-28). Show end dates, never a countdown or a forecast.
function RunningDasa({ running, utc, tz, tradition, onSeeAll }) {
  const { md, bhukti, antaram, next } = running
  const start = Math.max(md.start, utc.getTime())
  const done = Math.round(((Date.now() - start) / (md.end - start)) * 100)
  return (
    <section className="bc-run" aria-labelledby="bc-run-h">
      <h2 className="bc-run-label" id="bc-run-h">Running dasa</h2>
      <p className="bc-run-lord"><Graha lord={md.lord} tradition={tradition} /></p>
      <p className="bc-run-until">Until {monthYearLong(md.end)}</p>
      <div className="bc-run-bar" aria-hidden="true"><span style={{ width: `${done}%` }} /></div>
      <div className="bc-run-ends"><span>{monthYear(start)}</span><span>{monthYear(md.end)}</span></div>
      <dl>
        {[['Bhukti', bhukti], ['Antaram', antaram]].map(([label, x]) => (
          <div key={label} className="bc-run-row">
            <dt>{label}</dt>
            <dd><b><Graha lord={x.lord} tradition={tradition} /></b><span>Until <b>{dayFmt(x.end, tz)}</b></span></dd>
          </div>
        ))}
      </dl>
      {onSeeAll && (
        <>
          {next && <p className="bc-run-next">Next {next[0]}: <b>{GRAHA[next[1].lord].en}</b>, from {dayFmt(next[1].start, tz)}</p>}
          <button type="button" className="bc-run-all" onClick={onSeeAll}>See all dasa periods</button>
        </>
      )}
    </section>
  )
}

function AlsoNow({ chart, details, utc }) {
  const tz = details.place.tz
  const { birthMonth, saturn, jupiter, spells, starBirthday, age, today } = useMemo(() => {
    const nowMs = Date.now()
    const rasi = chart.star.rasi
    const birthMonth = birthPanchangam(utc, details.place, details.tradition).solar.month
    const sun = siderealLon('Sun', new Date(nowMs))
    const moon = siderealLon('Moon', new Date(nowMs))
    return {
      birthMonth,
      saturn: saturnNow(rasi, nowMs),
      jupiter: jupiterNow(rasi, nowMs),
      spells: chandrashtamam(rasi, nowMs),
      starBirthday: nextStarBirthday({ birthStar: chart.star.nakshatra, birthMonth, tradition: details.tradition, place: details.place }, nowMs),
      age: ageOn(details.date, localDate(new Date(nowMs), tz)),
      today: { tithi: tithiYogaKarana(sun, moon).tithi, star: NAKSHATRAS[Math.floor(moon / NAK_SPAN)].en },
    }
  }, [chart, details, utc, tz])
  const monthName = details.tradition === 'kerala' ? MALAYALAM_MONTHS[birthMonth] : TAMIL_MONTHS[birthMonth].en
  const change = saturn.signChange ? `Saturn changes sign on ${dayFmt(saturn.signChange, tz)}.` : ''
  const sat = saturn.kind === 'ezharai'
    ? { title: `Ezharai sani, phase ${saturn.phase} of 3 (${saturn.phaseName})`, sub: `From ${monthYear(saturn.start)} to about ${monthYear(saturn.end)}. ${change}` }
    : saturn.kind === 'ashtama'
      ? { title: 'Ashtama sani (Saturn in the 8th from your rasi)', sub: change }
      : saturn.kind === 'arthashtama'
        ? { title: 'Arthashtama sani (Saturn in the 4th from your rasi)', sub: change }
        : { title: `Saturn in the ${ORD(saturn.house)} from your rasi`, sub: change }
  const tiles = [
    ['Saturn', sat.title, sat.sub],
    ['Jupiter', `Guru in the ${ORD(jupiter.house)} from your rasi`, jupiter.signChange ? `Changes sign on ${dayFmt(jupiter.signChange, tz)}.` : ''],
    starBirthday && ['Star birthday', isoFmt(starBirthday), `${NAKSHATRAS[chart.star.nakshatra].en} in ${monthName}, by the star ${details.tradition === 'kerala' ? '6 nazhigai after sunrise' : 'at sunrise'} at ${details.place.name}.`],
    ['Age', `${age.years} years ${age.months} months`, ''],
  ].filter(Boolean)

  return (
    <section aria-labelledby="bc-also-h">
      <h2 className="bc-h" id="bc-also-h">Also now</h2>
      <dl className="bc-tiles">
        {tiles.map(([k, v, note]) => <div key={k} className="bc-tile"><dt>{k}</dt><dd><b>{v}</b>{note && <span>{note}</span>}</dd></div>)}
      </dl>
      <div className="card">
        <h3 className="bc-h">Chandrashtamam</h3>
        <p className="greet-sub">Moon in the 8th from your rasi</p>
        <ul className="bc-spells">
          {spells.map((x) => <li key={x.start}><span>{dayTimeFmt(x.start, tz)}</span><b>to {dayTimeFmt(x.end, tz)}</b></li>)}
        </ul>
      </div>
      <Rows title="Today" sub="Tithi and star right now" rows={[['Tithi', today.tithi], ['Star', today.star]]} />
      <p className="greet-sub bc-note">Transits are counted from your birth rasi (Moon sign). These are traditional labels, not predictions.</p>
    </section>
  )
}

function ChartTab({ chart, lang, setLang, details, utc, running, onSeeAll }) {
  const t = L[lang]
  return (
    <>
      {running && <RunningDasa running={running} utc={utc} tz={details.place.tz} tradition={details.tradition} onSeeAll={onSeeAll} />}
      <div className="bc-langs" role="group" aria-label="Label language">
        <span>Labels</span>
        {LANGS.map((l) => (
          <button key={l.id} type="button" className={`bc-lang ${lang === l.id ? 'on' : ''}`} aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>{l.label}</button>
        ))}
      </div>
      <div className="card">
        <h2 className="bc-h">{t.rasiChart}</h2>
        <RasiGrid title="Rasi chart" caption={t.rasi} grahas={chart.grahas} field="rasi" lang={lang} />
      </div>
      <div className="card">
        <h2 className="bc-h">{t.amsamChart}</h2>
        <RasiGrid title="Amsam chart" caption={t.amsam} grahas={chart.grahas} field="navamsa" lang={lang} />
        <div className="greet-sub bc-legend">{t.legend}</div>
      </div>
      <AlsoNow chart={chart} details={details} utc={utc} />
    </>
  )
}

const PAKSHA = { Shukla: 'Shukla (வளர்பிறை)', Krishna: 'Krishna (தேய்பிறை)' }
const PAKSHA_ML = { Shukla: 'Shukla (ശുക്ലപക്ഷം)', Krishna: 'Krishna (കൃഷ്ണപക്ഷം)' }
const clock = (d, tz) => (d ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: tz }) : '-')

function Rows({ title, sub, rows }) {
  return (
    <div className="card">
      <h2 className="bc-h">{title}</h2>
      {sub && <p className="greet-sub">{sub}</p>}
      <dl className="bc-rows">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </div>
  )
}

function PanchangamTab({ chart, details, utc }) {
  const p = useMemo(() => birthPanchangam(utc, details.place, details.tradition), [utc, details])
  const star = NAKSHATRAS[chart.star.nakshatra]
  const kerala = details.tradition === 'kerala'
  const both = bothFor(details.tradition)
  const tz = details.place.tz
  const day = [
    ['Weekday', both(WEEKDAYS[p.weekday])],
    kerala ? ['Kollam year', `ME ${p.kollamYear}`] : ['Tamil year', p.samvatsara],
    kerala
      ? ['Malayalam month, date', `${MALAYALAM_MONTHS[p.solar.month]} ${p.solar.day} (${RASIS[p.solar.month].ml} ${p.solar.day})`]
      : ['Tamil month, date', `${TAMIL_MONTHS[p.solar.month].en} ${p.solar.day} (${TAMIL_MONTHS[p.solar.month].ta} ${p.solar.day})`],
    ['Sunrise', clock(p.sunrise, tz)],
    ['Sunset', clock(p.sunset, tz)],
    ['Born after sunrise', p.nazhigai ? `${p.nazhigai.nazhigai} nazhigai ${p.nazhigai.vinadi} vinadi` : '-'],
  ]
  const panchangam = [
    ['Tithi', p.tithi],
    ['Paksha', kerala ? PAKSHA_ML[p.paksha] : PAKSHA[p.paksha]],
    ['Nakshatra', `${both(star)}, pada ${chart.star.pada}`],
    ['Yogam', p.yoga],
    ['Karanam', p.karana],
  ]
  const lords = [
    ['Star lord', both(GRAHA[DASA_LORDS[chart.star.nakshatra % 9].key])],
    ['Rasi', both(RASIS[chart.star.rasi])],
    ['Rasi lord', both(GRAHA[RASI_LORDS[chart.star.rasi]])],
    ['Lagna', both(RASIS[chart.lagna])],
    ['Lagna lord', both(GRAHA[RASI_LORDS[chart.lagna]])],
  ]
  return (
    <>
      <Rows title="Birth day" rows={day} />
      <Rows title="Panchangam" sub="At the time of birth" rows={panchangam} />
      <Rows title="Star, rasi and lagna" rows={lords} />
      <p className="greet-sub bc-note">
        Ayanamsa (Lahiri): {formatDeg(chart.ayanamsa)}. {kerala ? 'Kerala tradition: a month starts on the sankranti day only if the Sun enters the sign before aparahna (3/5 of daylight).'
          : 'Tamil tradition: a month starts on the sankranti day only if the Sun enters the sign before sunset.'}
        {' '}The day runs sunrise to sunrise, so a birth before sunrise takes the previous day. 1 nazhigai = 24 minutes, 1 vinadi = 24 seconds.
      </p>
    </>
  )
}

const DIGNITY = { exalted: 'Exalted', debilitated: 'Debilitated', own: 'Own sign' }

function PlanetsTab({ chart, tradition }) {
  const native = nativeFor(tradition)
  return (
    <>
      <div className="card">
        <h2 className="bc-h">Planets at birth</h2>
        <p className="greet-sub">Rasi and degree, then star and pada</p>
        <ul className="bc-planets">
          {chart.grahas.map((g) => (
            <li key={g.key}>
              <div className="bc-planet">
                <div className="bc-planet-name">
                  <b>{g.en}</b> <span className="bc-native">{native(g)}</span>
                  {g.vakra && <span className="bc-badge bc-badge-vakra">Vakra</span>}
                  {g.dignity && <span className={`bc-badge bc-badge-${g.dignity}`}>{DIGNITY[g.dignity]}</span>}
                </div>
                <div>{RASIS[g.rasi].en} {formatDeg(g.degInRasi)}</div>
                <div className="bc-planet-star">{NAKSHATRAS[g.nakshatra].en}, pada {g.pada}</div>
              </div>
              <div className="bc-house"><span>House</span> <b>{g.house}</b></div>
            </li>
          ))}
        </ul>
      </div>
      <p className="greet-sub bc-note">Vakra = retrograde, from the planet's motion at birth. Houses are counted from the lagna. Exalted, debilitated and own sign follow the classical Parashari sign table. Rahu and Ketu use the mean node, as Tamil jathagams do.</p>
    </>
  )
}

// One tappable period; children render only once it is open.
function Period({ title, dates, now, children }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={now ? 'on' : undefined}>
      <button type="button" className="bc-period" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>{title}</b><span>{dates}</span></span>
        <ChevronDown size={18} strokeWidth={2.5} aria-hidden="true" className={open ? 'bc-open' : undefined} />
      </button>
      {open && children()}
    </li>
  )
}

function DasaTab({ timeline, running, utc, tz, tradition }) {
  const nowMs = Date.now()
  const birth = utc.getTime()
  const lived = (list) => list.filter((x) => x.end > birth)
  const months = (x) => `${monthYear(Math.max(x.start, birth))} to ${monthYear(x.end)}`
  const days = (x) => `${dayFmt(Math.max(x.start, birth), tz)} to ${dayFmt(x.end, tz)}`
  const name = (x) => <>{GRAHA[x.lord].en}{nowMs >= x.start && nowMs < x.end ? ', now' : ''} <span className="bc-native">{nativeFor(tradition)(GRAHA[x.lord])}</span></>

  const antaramRows = (list, date) => list.map((a) => (
    <li key={a.start} className={`bc-antaram ${nowMs >= a.start && nowMs < a.end ? 'on' : ''}`}><span>{name(a)}</span><span className="bc-num">{date(a)}</span></li>
  ))
  const bhuktiRows = (list) => list.map((b) => (
    <Period key={b.start} title={name(b)} dates={months(b)} now={b === running?.bhukti}>
      {() => <ul className="bc-periods bc-sub" aria-label={`Antarams of ${GRAHA[b.lord].en} bhukti`}>{antaramRows(lived(antarams(b)), days)}</ul>}
    </Period>
  ))
  // Finished periods fold into one row, so the running one is near the top.
  const folded = (list, what, rows) => {
    const past = list.filter((x) => x.end <= nowMs)
    return (
      <>
        {past.length > 0 && (
          <Period title={`${past.length} finished ${what}${past.length === 1 ? '' : 's'}`} dates={`${monthYear(Math.max(past[0].start, birth))} to ${monthYear(past[past.length - 1].end)}`}>
            {() => <ul className="bc-periods bc-sub" aria-label={`Finished ${what}s`}>{rows(past)}</ul>}
          </Period>
        )}
        {rows(list.filter((x) => x.end > nowMs))}
      </>
    )
  }

  return (
    <>
      {running && (
        <>
          <RunningDasa running={running} utc={utc} tz={tz} tradition={tradition} />
          <div className="card">
            <h2 className="bc-h">Antarams in {GRAHA[running.bhukti.lord].en} bhukti</h2>
            <p className="greet-sub">Each one runs until the date shown</p>
            <ul className="bc-periods">{folded(lived(antarams(running.bhukti)), 'antaram', (list) => antaramRows(list, (a) => dayFmt(a.end, tz)))}</ul>
          </div>
          <div className="card">
            <h2 className="bc-h">Bhuktis in {GRAHA[running.md.lord].en} dasa</h2>
            <p className="greet-sub">Tap a bhukti for its antarams</p>
            <ul className="bc-periods">{folded(lived(running.md.bhuktis), 'bhukti', bhuktiRows)}</ul>
          </div>
        </>
      )}
      <div className="card">
        <h2 className="bc-h">All dasas</h2>
        <p className="greet-sub">Tap a dasa for its bhuktis</p>
        <ul className="bc-periods">
          {timeline.periods.map((p) => (
            <Period key={p.start} title={name(p)} dates={months(p)} now={p === running?.md}>
              {() => <ul className="bc-periods bc-sub" aria-label={`Bhuktis of ${GRAHA[p.lord].en} dasa`}>{bhuktiRows(lived(p.bhuktis))}</ul>}
            </Period>
          ))}
        </ul>
      </div>
      <p className="greet-sub bc-note">
        Dasa balance at birth: <b>{GRAHA[timeline.balance.lord].en} {formatYears(timeline.balance.years)}</b>. Vimshottari,
        longitude method, 365.25-day years. Family jathagams often take the star's end time from a
        panchangam, so their dates can differ by a few months.
      </p>
    </>
  )
}

export default function ChartView({ details, back }) {
  const utc = useMemo(() => toUtc(details), [details])
  const chart = useMemo(() => buildChart({ utc, lat: details.place.lat, lon: details.place.lon }), [utc, details])
  const timeline = useMemo(() => dasaTimeline(chart.moonLon, utc.getTime()), [chart, utc])
  const running = runningPeriods(timeline, Date.now())
  const [params, setParams] = useSearchParams()
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'chart'
  const showTab = (id) => setParams({ tab: id }, { replace: true })
  const [lang, setLang] = useState(details.tradition === 'kerala' ? 'ml' : 'ta')
  const offsetUsed = details.offsetOverride || utcOffsetLabel(offsetAt(utc, details.place.tz)).slice(3)
  const star = NAKSHATRAS[chart.star.nakshatra]
  const name = (x) => (lang === 'en' ? x.en : x[lang])

  return (
    <>
      <div className="bc-topbar">
        {back}
        <div className="bc-top-actions">
          <Link to={`/birth-chart/${details.id}/edit`} className="bc-top-btn">Edit</Link>
          <DownloadCard details={details} chart={chart} timeline={timeline} utc={utc} />
        </div>
      </div>
      <h1 className="bc-name">{details.name}</h1>
      <p className="greet-sub">
        {formatBirthDate(details.date)}, {details.hour12}:{String(details.minute).padStart(2, '0')} {details.ampm} - {details.place.name} (UTC{offsetUsed})
      </p>
      <dl className="bc-facts">
        <div><dt>Star</dt><dd>{name(star)} {chart.star.pada}</dd></div>
        <div><dt>Rasi</dt><dd>{name(RASIS[chart.star.rasi])}</dd></div>
        <div><dt>Lagna</dt><dd>{name(RASIS[chart.lagna])}</dd></div>
      </dl>

      {chart.warnings.length > 0 && (
        <div className="bc-warning" role="status">
          <AlertTriangle size={16} strokeWidth={2.5} aria-hidden="true" />
          <div>
            {chart.warnings.includes('moon-edge') && <p>The Moon is close to the edge of a pada. A family jathagam made with a traditional panchangam may show the neighbouring pada or star. Check your paper jathagam.</p>}
            {chart.warnings.includes('lagna-edge') && <p>The lagna is close to the edge of a sign. A few minutes' difference in birth time changes it. Check your paper jathagam.</p>}
          </div>
        </div>
      )}

      <nav className="bc-tabs" aria-label="Chart sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`bc-tab ${tab === t.id ? 'on' : ''}`} aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => showTab(t.id)}>{t.label}</button>
        ))}
      </nav>

      {tab === 'chart' && <ChartTab chart={chart} lang={lang} setLang={setLang} details={details} utc={utc} running={running} onSeeAll={() => showTab('dasa')} />}
      {tab === 'panchangam' && <PanchangamTab chart={chart} details={details} utc={utc} />}
      {tab === 'planets' && <PlanetsTab chart={chart} tradition={details.tradition} />}
      {tab === 'dasa' && <DasaTab timeline={timeline} running={running} utc={utc} tz={details.place.tz} tradition={details.tradition} />}

      <DisclaimerLine />
      <p className="greet-sub bc-method">
        Method: drik positions from astronomy-engine, Lahiri (Chitrapaksha) ayanamsa, mean Rahu and Ketu,
        houses counted from the lagna sign. Places: {PLACES_ATTRIBUTION}.
      </p>
    </>
  )
}
