// Kyiv dates and times. The GitHub runners use UTC; the schedule and the posts use Kyiv time.

const pad2 = (n) => String(n).padStart(2, '0')

const KYIV = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

// Kyiv wall clock of a moment: { y, mo, d, h, mi, s } as numbers.
function wall(date) {
  const p = {}
  for (const { type, value } of KYIV.formatToParts(date)) p[type] = Number(value)
  return { y: p.year, mo: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second }
}

// A moment -> { ymd: 'YYYY-MM-DD', minutes since Kyiv midnight }.
function kyivNow(date) {
  const w = wall(date)
  return { ymd: `${w.y}-${pad2(w.mo)}-${pad2(w.d)}`, minutes: w.h * 60 + w.mi }
}

function addDaysYmd(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

const WEEKDAYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

// 'Сьогодні, пн 07.12' or 'Завтра, вт 08.12'.
function dayLabel(ymd, todayYmd) {
  const [y, m, d] = ymd.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${ymd === todayYmd ? 'Сьогодні' : 'Завтра'}, ${weekday} ${pad2(d)}.${pad2(m)}`
}

// Kyiv offset from UTC at a moment, in milliseconds.
function offsetMs(ms) {
  const w = wall(new Date(ms))
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000
}

// The archive writes Kyiv wall time with a false '+00:00' ('2026-12-07T18:39:06+00:00').
// Read the wall time as UTC, then move it by the Kyiv offset (checked twice for DST days).
function archiveTimeToDate(dateCreate) {
  const guess = Date.parse(String(dateCreate).slice(0, 19) + 'Z')
  if (Number.isNaN(guess)) return new Date(NaN)
  const first = guess - offsetMs(guess)
  return new Date(guess - offsetMs(first))
}

module.exports = { kyivNow, addDaysYmd, dayLabel, archiveTimeToDate }
