// Post texts for the Telegram channel (parse_mode HTML). All text comes from these templates.
// Interval = { start, end } in minutes since midnight. A row is 48 half-hours: '1' outage, '0' power.

const { dayLabel } = require('./kyiv.js')

const pad2 = (n) => String(n).padStart(2, '0')

function rowToIntervals(row) {
  const out = []
  for (let i = 0; i < row.length; ) {
    if (row[i] !== '1') {
      i++
      continue
    }
    let j = i
    while (j < row.length && row[j] === '1') j++
    out.push({ start: i * 30, end: j * 30 })
    i = j
  }
  return out
}

// 'HH:MM'. The end of the day is '24:00'.
const fmtTime = (m) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`

// '10:00 – 11:30' (en dash with spaces).
const fmtRange = (iv) => `${fmtTime(iv.start)} – ${fmtTime(iv.end)}`

// The line before the outage times.
const LEAD = 'Світло буде відсутнє:'

const same = (a, b) => a.start === b.start && a.end === b.end
const overlap = (a, b) => a.start < b.end && b.start < a.end

// Pairs the old and new intervals of a day for a change post:
// equal → unchanged; overlapping one to one → changed; the rest → added or removed.
function pairChanges(oldIvs, newIvs) {
  const out = []
  let olds = oldIvs.slice()
  let news = []
  for (const n of newIvs) {
    const i = olds.findIndex((o) => same(o, n))
    if (i >= 0) {
      out.push({ now: n, was: null })
      olds.splice(i, 1)
    } else news.push(n)
  }
  const paired = new Set()
  for (const n of news) {
    const hits = olds.filter((o) => overlap(o, n))
    if (hits.length !== 1) continue
    const o = hits[0]
    if (news.filter((m) => overlap(o, m)).length !== 1) continue
    out.push({ now: n, was: o })
    paired.add(n).add(o)
  }
  news = news.filter((n) => !paired.has(n))
  olds = olds.filter((o) => !paired.has(o))
  for (const n of news) out.push({ now: n, was: null })
  for (const o of olds) out.push({ now: null, was: o })
  const key = (e) => (e.now || e.was).start
  return out.sort((a, b) => key(a) - key(b) || (a.now ? 0 : 1) - (b.now ? 0 : 1))
}

function line(e) {
  if (e.now && e.was) return `<b>${fmtRange(e.now)}</b>  <s>${fmtRange(e.was)}</s>`
  if (e.now) return `<b>${fmtRange(e.now)}</b>`
  return `<s>${fmtRange(e.was)}</s>`
}

// A day posted for the first time.
function dayPost(ymd, todayYmd, row) {
  const label = dayLabel(ymd, todayYmd)
  const ivs = rowToIntervals(row)
  if (ivs.length === 0) return `<b>✅ ${label} — без відключень</b>`
  const lines = ivs.map((iv) => `<b>${fmtRange(iv)}</b>`).join('\n')
  return `<b>⚡ ${label}</b>\n${LEAD}\n<blockquote>${lines}</blockquote>`
}

// A day whose schedule changed: all current outages bold, replaced and removed ones struck through.
function changePost(ymd, todayYmd, oldRow, newRow) {
  const ivs = rowToIntervals(newRow)
  const lines = pairChanges(rowToIntervals(oldRow || ''), ivs).map(line).join('\n')
  const head = `<b>🔄 ${dayLabel(ymd, todayYmd)} — графік змінено</b>`
  if (ivs.length === 0) return `${head}\n<blockquote>${lines}</blockquote>\n\n<i>без відключень</i>`
  return `${head}\n${LEAD}\n<blockquote>${lines}</blockquote>`
}

// A reminder shortly before an outage. inMin: the minutes left to its start.
function reminderPost(iv, inMin) {
  return `<b>⏰ Через ${inMin} хв відключення</b>\n<blockquote><b>${fmtRange(iv)}</b></blockquote>`
}

// 23:00–07:00 Kyiv: posts arrive without sound.
const isQuiet = (minutes) => minutes < 7 * 60 || minutes >= 23 * 60

module.exports = { rowToIntervals, fmtRange, pairChanges, dayPost, changePost, reminderPost, isQuiet }
