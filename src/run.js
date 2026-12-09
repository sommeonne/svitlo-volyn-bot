// One bot run: read the archive, post what is new for subqueue 6.2, update the state.
// All I/O comes in through deps, so the rules can be tested with fakes.

const { kyivNow, addDaysYmd, archiveTimeToDate } = require('./kyiv.js')
const { latestItem } = require('./archive.js')
const { isQuiet, reminderPost, fmtRange } = require('./messages.js')
const { decideDay } = require('./decide.js')
const { readScheduleImage } = require('./schedule-image.js')
const { dueOutages, staleReminders } = require('./remind.js')

const GROUP = '6.2'
const DOWN_REPORT_MS = 60 * 60000 // report a failing archive after 60 minutes
const KEEPALIVE_MS = 7 * 24 * 60 * 60000
const POST_LOG = 50
const LASTING = ['archive', 'telegram', 'unreadable'] // problems that last over runs; reported once

// The 6.2 row of a schedule image. A cell of an unknown colour makes the image unreadable.
function readRow62(bytes, read = readScheduleImage) {
  const row = read(bytes)[GROUP]
  if (!/^[01]{48}$/.test(row)) throw new Error(`${GROUP} row is not readable: ${row}`)
  return row
}

// deps: { fetchArchive(fromYmd, toYmd), fetchImage(url), readRow(bytes),
//         send(text, { silent }) -> messageId, remove?(messageId), log?(line) }
// Returns { state, posts, problems, exitCode }. exitCode 1 = a problem not reported before.
async function runOnce(input, deps, now) {
  const state = structuredClone(input)
  const log = deps.log || (() => {})
  const { ymd: today, minutes } = kyivNow(now)
  const tomorrow = addDaysYmd(today, 1)
  for (const ymd of Object.keys(state.days)) if (ymd < today) delete state.days[ymd]

  const problems = new Set()
  const posts = []
  let loadFailed = false
  let items = null
  try {
    items = await deps.fetchArchive(addDaysYmd(today, -1), addDaysYmd(today, 2))
  } catch (e) {
    loadFailed = true
    log(`archive: ${e.message}`)
  }

  for (const ymd of items ? [today, tomorrow] : []) {
    const item = latestItem(items, ymd)
    if (!item) {
      log(`${ymd}: not published`)
      continue
    }
    const url = item.imageUrl.contentUrl
    const created = item.dateCreate
    const prev = state.days[ymd]
    if (prev && prev.url === url) {
      log(`${ymd} ${url}: already read`)
      continue
    }
    let bytes
    try {
      bytes = await deps.fetchImage(url)
    } catch (e) {
      loadFailed = true
      log(`${ymd} ${url}: ${e.message}`)
      continue
    }
    let row
    try {
      row = deps.readRow(bytes)
    } catch (e) {
      state.days[ymd] = { ...(prev || { row: null, posted: false }), url, created, unreadable: true }
      log(`${ymd} ${url}: ${e.message}`)
      continue
    }
    const { kind, text } = decideDay(prev, row, { ymd, todayYmd: today, nowMinutes: minutes })
    const silent = isQuiet(minutes)
    let messageId = (prev && prev.messageId) || null
    if (kind) {
      try {
        messageId = (await deps.send(text, { silent })) || null
      } catch (e) {
        problems.add('telegram')
        log(`${ymd} ${url}: ${e.message}`)
        continue
      }
    }
    // Save the day at once after a post, so nothing later in this run can make it post again.
    state.days[ymd] = { url, created, row, posted: true, unreadable: false, messageId }
    // The new post replaces the old post of the day, so the channel shows one current post a day.
    if (kind && prev && prev.messageId && deps.remove) {
      try {
        await deps.remove(prev.messageId)
      } catch (e) {
        log(`${ymd}: old post ${prev.messageId} not deleted: ${e.message}`)
      }
    }
    if (!kind) {
      log(`${ymd} ${url}: ${GROUP} has no change that matters, no post`)
      continue
    }
    posts.push({ ymd, kind, text, silent })
    const at = archiveTimeToDate(created).getTime()
    const delayMin = Number.isNaN(at) ? null : Math.round((now.getTime() - at) / 60000)
    state.posts.push({ at: now.toISOString(), day: ymd, kind: row.includes('1') ? kind : 'none', delayMin })
    log(`${ymd} ${url}: posted (${kind}${silent ? ', silent' : ''}, ${delayMin} min after the version)`)
  }
  await remind(state, deps, { today, minutes, problems, log })
  // A day whose newest version cannot be read (for example a new colour in the table) is one
  // lasting problem until a readable version comes, however many versions come meanwhile.
  if (Object.values(state.days).some((d) => d.unreadable)) problems.add('unreadable')
  state.posts = state.posts.slice(-POST_LOG)

  if (loadFailed) {
    state.downSince = state.downSince || now.toISOString()
    if (now - Date.parse(state.downSince) >= DOWN_REPORT_MS) problems.add('archive')
  } else {
    state.downSince = null
  }

  const list = [...problems]
  const exitCode = list.some((p) => !input.reported.includes(p)) ? 1 : 0
  state.reported = list.filter((p) => LASTING.includes(p))
  if (!state.keepaliveAt || now - Date.parse(state.keepaliveAt) >= KEEPALIVE_MS) state.keepaliveAt = now.toISOString()
  return { state, posts, problems: list, exitCode }
}

// Reminders for today's outages, after the day posts, so a change post comes first.
// A reminder whose outage moved or went away before it started is deleted. The new time gets its own.
async function remind(state, deps, { today, minutes, problems, log }) {
  state.reminders = (state.reminders || []).filter((r) => r.day === today)
  const row = state.days[today] && state.days[today].row
  if (typeof row !== 'string') return
  for (const r of staleReminders(row, state.reminders, minutes)) {
    state.reminders = state.reminders.filter((x) => x !== r)
    if (!r.messageId || !deps.remove) continue
    try {
      await deps.remove(r.messageId)
    } catch (e) {
      log(`${today}: old reminder ${r.messageId} not deleted: ${e.message}`)
    }
  }
  for (const iv of dueOutages(row, state.reminders, minutes)) {
    const inMin = iv.start - minutes
    let messageId
    try {
      messageId = (await deps.send(reminderPost(iv, inMin), { silent: false })) || null
    } catch (e) {
      problems.add('telegram')
      log(`${today}: reminder for ${fmtRange(iv)}: ${e.message}`)
      continue
    }
    state.reminders.push({ day: today, start: iv.start, end: iv.end, messageId })
    log(`${today}: reminder for ${fmtRange(iv)} (${inMin} min before)`)
  }
}

module.exports = { runOnce, readRow62 }
