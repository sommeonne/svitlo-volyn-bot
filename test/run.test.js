// One bot run with fake I/O: when it posts, what it remembers, and how it reports failures.
// Times are UTC. Kyiv is UTC+2 in December.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { runOnce, readRow62 } = require('../src/run.js')
const { emptyState } = require('../src/state.js')
const { dayPost, changePost, reminderPost } = require('../src/messages.js')
const { row } = require('./helpers.js')

const T = '2026-12-07'
const M = '2026-12-08'
const A = row([10, 11.5], [18.5, 22])
const B = row([10, 11.5], [19, 22])
const NOW = new Date('2026-12-07T16:00:00Z') // 18:00 Kyiv
const later = (minutes) => new Date(NOW.getTime() + minutes * 60000)

const item = (ymd, created, url) => ({ id: url, dateGraph: `${ymd}T00:00:00+00:00`, dateCreate: `${created}+00:00`, imageUrl: { contentUrl: url } })
const I1 = [item(T, '2026-12-07T17:50:00', '/t1'), item(M, '2026-12-07T17:55:00', '/m1')]
const ROWS = { '/t1': A, '/m1': B }

// Fake I/O. fetchImage returns the URL, and readRow looks the row up by it ('bad' = unreadable).
function deps(items, rows, opts = {}) {
  const d = { sent: [], images: [] }
  d.fetchArchive = async () => {
    if (opts.archiveFails) throw new Error('Archive: HTTP 522')
    return items
  }
  d.fetchImage = async (url) => {
    d.images.push(url)
    if (opts.imageFails) throw new Error('Image: HTTP 522')
    return url
  }
  d.readRow = (url) => {
    if (rows[url] === 'bad') throw new Error('6.2 row is not readable')
    return rows[url]
  }
  d.removed = []
  d.send = async (text, { silent }) => {
    if (opts.sendFails && opts.sendFails(text)) throw new Error('Telegram: Bad Request')
    d.sent.push({ text, silent })
    return (opts.firstId || 101) + d.sent.length - 1
  }
  d.remove = async (messageId) => {
    if (opts.removeFails) throw new Error('Telegram: Bad Request: message to delete not found')
    d.removed.push(messageId)
  }
  return d
}

const firstState = async () => (await runOnce(emptyState(), deps(I1, ROWS), NOW)).state

test('first run posts today, then tomorrow', async () => {
  const d = deps(I1, ROWS)
  const r = await runOnce(emptyState(), d, NOW)
  assert.deepEqual(d.sent, [
    { text: dayPost(T, T, A), silent: false },
    { text: dayPost(M, T, B), silent: false },
  ])
  assert.deepEqual(r.posts.map((p) => [p.ymd, p.kind]), [[T, 'new'], [M, 'new']])
  assert.equal(r.exitCode, 0)
  assert.equal(r.state.posts[0].delayMin, 10)
  assert.equal(r.state.days[T].posted, true)
})

test('runOnce does not change the state it gets', async () => {
  const s = emptyState()
  await runOnce(s, deps(I1, ROWS), NOW)
  assert.deepEqual(s, emptyState())
})

test('a new version that does not change 6.2 gives no post but is remembered', async () => {
  const d = deps([...I1, item(T, '2026-12-07T17:58:00', '/t2')], { ...ROWS, '/t2': A })
  const r = await runOnce(await firstState(), d, later(5))
  assert.deepEqual(d.sent, [])
  assert.equal(r.state.days[T].url, '/t2')
})

test('a change only in past hours gives no post', async () => {
  const past = row([9, 11.5], [18.5, 22])
  const d = deps([...I1, item(T, '2026-12-07T17:58:00', '/t2')], { ...ROWS, '/t2': past })
  const r = await runOnce(await firstState(), d, later(5))
  assert.deepEqual(d.sent, [])
  assert.equal(r.state.days[T].row, past)
})

test('night post is silent', async () => {
  const d = deps([...I1, item(M, '2026-12-07T23:20:00', '/m2')], { ...ROWS, '/m2': A })
  await runOnce(await firstState(), d, new Date('2026-12-07T21:30:00Z'))
  assert.equal(d.sent.length, 1)
  assert.equal(d.sent[0].silent, true)
  assert.ok(d.sent[0].text.startsWith('<b>🔄 Завтра, вт 08.12'), d.sent[0].text)
})

test('midnight roll-over does not post again', async () => {
  const d = deps(I1, ROWS)
  const r = await runOnce(await firstState(), d, new Date('2026-12-07T22:05:00Z'))
  assert.deepEqual(d.sent, [])
  assert.deepEqual(Object.keys(r.state.days), [M])
})

test('unreadable version: no post, one failure, no retry', async () => {
  const items = [...I1, item(T, '2026-12-07T17:58:00', '/t2')]
  const rows = { ...ROWS, '/t2': 'bad' }
  const d1 = deps(items, rows)
  const r1 = await runOnce(await firstState(), d1, later(5))
  assert.deepEqual(d1.sent, [])
  assert.equal(r1.exitCode, 1)
  assert.deepEqual(r1.problems, ['unreadable'])
  assert.deepEqual(r1.state.days[T], { url: '/t2', created: '2026-12-07T17:58:00+00:00', row: A, posted: true, unreadable: true, messageId: 101 })
  const d2 = deps(items, rows)
  const r2 = await runOnce(r1.state, d2, later(10))
  assert.equal(r2.exitCode, 0)
  assert.deepEqual(d2.images, [])
})

test('after an unreadable version, the next one compares with the last good row', async () => {
  const items = [...I1, item(T, '2026-12-07T17:58:00', '/t2')]
  const rows = { ...ROWS, '/t2': 'bad', '/t3': B }
  const r1 = await runOnce(await firstState(), deps(items, rows), later(5))
  const d = deps([...items, item(T, '2026-12-07T18:03:00', '/t3')], rows)
  await runOnce(r1.state, d, later(10))
  assert.deepEqual(d.sent, [{ text: changePost(T, T, A, B), silent: false }])
})

test('archive down: one failure after 60 minutes', async () => {
  let state = emptyState()
  const codes = []
  for (const m of [0, 59, 60, 65]) {
    const r = await runOnce(state, deps([], {}, { archiveFails: true }), later(m))
    codes.push(r.exitCode)
    state = r.state
    assert.equal(state.downSince, NOW.toISOString())
  }
  assert.deepEqual(codes, [0, 0, 1, 0])
  const r = await runOnce(state, deps(I1, ROWS), later(70))
  assert.equal(r.state.downSince, null)
  assert.deepEqual(r.state.reported, [])
})

test('image download failure retries next run', async () => {
  const items = [I1[0]]
  const d1 = deps(items, ROWS, { imageFails: true })
  const r1 = await runOnce(emptyState(), d1, NOW)
  assert.deepEqual(d1.sent, [])
  assert.deepEqual(r1.state.days, {})
  assert.equal(r1.state.downSince, NOW.toISOString())
  assert.equal(r1.exitCode, 0)
  const d2 = deps(items, ROWS)
  const r2 = await runOnce(r1.state, d2, later(5))
  assert.equal(d2.sent.length, 1)
  assert.equal(r2.state.downSince, null)
})

test('Telegram failure: retry next run, one failure', async () => {
  const items = [I1[0]]
  const fails = { sendFails: () => true }
  const r1 = await runOnce(emptyState(), deps(items, ROWS, fails), NOW)
  assert.equal(r1.exitCode, 1)
  assert.deepEqual(r1.problems, ['telegram'])
  assert.equal(r1.state.days[T], undefined)
  const r2 = await runOnce(r1.state, deps(items, ROWS, fails), later(5))
  assert.equal(r2.exitCode, 0)
  const d3 = deps(items, ROWS)
  const r3 = await runOnce(r2.state, d3, later(10))
  assert.equal(d3.sent.length, 1)
  assert.deepEqual(r3.state.reported, [])
})

test('Telegram fails for today only: tomorrow is still saved', async () => {
  const r = await runOnce(emptyState(), deps(I1, ROWS, { sendFails: (t) => t.includes('Сьогодні') }), NOW)
  assert.equal(r.state.days[M].posted, true)
  assert.equal(r.state.days[T], undefined)
})

test('post log keeps the last 50', async () => {
  const s = emptyState()
  for (let i = 0; i < 50; i++) s.posts.push({ at: 'old', day: T, kind: 'new', delayMin: 0 })
  const r = await runOnce(s, deps([I1[0]], ROWS), NOW)
  assert.equal(r.state.posts.length, 50)
  assert.deepEqual(r.state.posts[49], { at: NOW.toISOString(), day: T, kind: 'new', delayMin: 10 })
})

test('a day with no outages is logged as none', async () => {
  const r = await runOnce(emptyState(), deps([I1[0]], { '/t1': row() }), NOW)
  assert.equal(r.state.posts[0].kind, 'none')
})

test('keepalive date moves weekly', async () => {
  const day = 24 * 60
  const r1 = await runOnce(emptyState(), deps([], {}), NOW)
  assert.equal(r1.state.keepaliveAt, NOW.toISOString())
  const r2 = await runOnce(r1.state, deps([], {}), later(6 * day))
  assert.equal(r2.state.keepaliveAt, NOW.toISOString())
  const r3 = await runOnce(r2.state, deps([], {}), later(7 * day))
  assert.equal(r3.state.keepaliveAt, later(7 * day).toISOString())
})

test('readRow62 reads subqueue 6.2 and rejects unknown cells', () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', 'gpv-2026-12-07.png')))
  assert.equal(readRow62(bytes), A)
  assert.throws(() => readRow62(bytes, () => ({ '6.2': '0?' + '0'.repeat(46) })), /not readable/)
})

test('a version with no archive time still saves the day after the post', async () => {
  const d = deps([{ ...item(T, '2026-12-07T17:50:00', '/t1'), dateCreate: null }], ROWS)
  const r = await runOnce(emptyState(), d, NOW)
  assert.equal(d.sent.length, 1)
  assert.equal(r.state.days[T].posted, true)
  assert.equal(r.state.posts[0].delayMin, null)
})

test('a new image format: one failure for many unreadable versions', async () => {
  const rows = { ...ROWS, '/t2': 'bad', '/t3': 'bad', '/t4': A }
  const v = (n, created) => item(T, created, `/t${n}`)
  const r1 = await runOnce(await firstState(), deps([...I1, v(2, '2026-12-07T17:58:00')], rows), later(5))
  assert.equal(r1.exitCode, 1)
  assert.deepEqual(r1.problems, ['unreadable'])
  const r2 = await runOnce(r1.state, deps([...I1, v(3, '2026-12-07T18:02:00')], rows), later(10))
  assert.equal(r2.exitCode, 0)
  const r3 = await runOnce(r2.state, deps([...I1, v(4, '2026-12-07T18:07:00')], rows), later(15))
  assert.equal(r3.state.days[T].unreadable, false)
  assert.deepEqual(r3.state.reported, [])
})

test('the first post of a day stores its message ID', async () => {
  const r = await runOnce(emptyState(), deps(I1, ROWS), NOW)
  assert.equal(r.state.days[T].messageId, 101)
  assert.equal(r.state.days[M].messageId, 102)
})

test('a change post replaces the old post of the day', async () => {
  const d = deps([...I1, item(T, '2026-12-07T17:58:00', '/t2')], { ...ROWS, '/t2': B }, { firstId: 103 })
  const r = await runOnce(await firstState(), d, later(5))
  assert.equal(d.sent.length, 1)
  assert.deepEqual(d.removed, [101])
  assert.equal(r.state.days[T].messageId, 103)
})

test('no post, no delete', async () => {
  const d = deps([...I1, item(T, '2026-12-07T17:58:00', '/t2')], { ...ROWS, '/t2': A })
  const r = await runOnce(await firstState(), d, later(5))
  assert.deepEqual(d.removed, [])
  assert.equal(r.state.days[T].messageId, 101)
})

test('a failed delete keeps the new post and is not a problem', async () => {
  const d = deps([...I1, item(T, '2026-12-07T17:58:00', '/t2')], { ...ROWS, '/t2': B }, { firstId: 103, removeFails: true })
  const r = await runOnce(await firstState(), d, later(5))
  assert.equal(d.sent.length, 1)
  assert.equal(r.exitCode, 0)
  assert.equal(r.state.days[T].messageId, 103)
})

test('a day posted before message IDs were saved changes without a delete', async () => {
  const s = await firstState()
  delete s.days[T].messageId
  const d = deps([...I1, item(T, '2026-12-07T17:58:00', '/t2')], { ...ROWS, '/t2': B }, { firstId: 103 })
  const r = await runOnce(s, d, later(5))
  assert.deepEqual(d.removed, [])
  assert.equal(r.state.days[T].messageId, 103)
})

// Reminders. Row A of today has the outage 18:30 – 22:00. firstState() posts today (101) and tomorrow (102).
const IV = { start: 1110, end: 1320 } // A's 18:30 – 22:00

test('reminder 15 minutes before an outage, once', async () => {
  const d = deps(I1, ROWS, { firstId: 201 })
  const r = await runOnce(await firstState(), d, later(15))
  assert.deepEqual(d.sent, [{ text: reminderPost(IV, 15), silent: false }])
  assert.deepEqual(r.state.reminders, [{ day: T, ...IV, messageId: 201 }])
  assert.equal(r.state.posts.length, 2)
  const d2 = deps(I1, ROWS)
  await runOnce(r.state, d2, later(20))
  assert.deepEqual(d2.sent, [])
})

test('when the 18:15 run fails, the 18:20 run sends the reminder', async () => {
  const d = deps(I1, ROWS)
  await runOnce(await firstState(), d, later(20))
  assert.deepEqual(d.sent, [{ text: reminderPost(IV, 10), silent: false }])
})

test('the 18:25 run is the last that sends the reminder', async () => {
  const d = deps(I1, ROWS)
  await runOnce(await firstState(), d, later(25))
  assert.deepEqual(d.sent, [{ text: reminderPost(IV, 5), silent: false }])
  const d2 = deps(I1, ROWS)
  await runOnce(await firstState(), d2, later(26))
  assert.deepEqual(d2.sent, [])
})

test('no reminder at 06:45 for an outage at 07:00', async () => {
  const d = deps([item(T, '2026-12-07T05:00:00', '/n1')], { '/n1': row([7, 9]) })
  const r = await runOnce(emptyState(), d, new Date('2026-12-07T04:45:00Z'))
  assert.equal(d.sent.length, 1) // the day post only
  assert.deepEqual(r.state.reminders, [])
})

test('a change deletes the reminder of a moved outage, and the new time gets its own reminder', async () => {
  const r1 = await runOnce(await firstState(), deps(I1, ROWS, { firstId: 201 }), later(15))
  const C = row([10, 11.5], [19, 22])
  const items = [...I1, item(T, '2026-12-07T18:18:00', '/t2')]
  const d2 = deps(items, { ...ROWS, '/t2': C }, { firstId: 301 })
  const r2 = await runOnce(r1.state, d2, later(20))
  assert.deepEqual(d2.sent, [{ text: changePost(T, T, A, C), silent: false }])
  assert.deepEqual(d2.removed, [101, 201])
  assert.deepEqual(r2.state.reminders, [])
  const d3 = deps(items, { ...ROWS, '/t2': C }, { firstId: 401 })
  const r3 = await runOnce(r2.state, d3, later(45))
  assert.deepEqual(d3.sent, [{ text: reminderPost({ start: 1140, end: 1320 }, 15), silent: false }])
  assert.deepEqual(r3.state.reminders, [{ day: T, start: 1140, end: 1320, messageId: 401 }])
})

test('a change that does not touch the reminded outage keeps the reminder', async () => {
  const r1 = await runOnce(await firstState(), deps(I1, ROWS, { firstId: 201 }), later(15))
  const C = row([10, 11.5], [18.5, 22], [23, 24])
  const d2 = deps([...I1, item(T, '2026-12-07T18:18:00', '/t2')], { ...ROWS, '/t2': C }, { firstId: 301 })
  const r2 = await runOnce(r1.state, d2, later(20))
  assert.deepEqual(d2.removed, [101])
  assert.deepEqual(r2.state.reminders, [{ day: T, ...IV, messageId: 201 }])
})

test('a change post comes before the reminder in the same run', async () => {
  const C = row([10, 11.5], [18.5, 23])
  const d = deps([...I1, item(T, '2026-12-07T18:14:00', '/t2')], { ...ROWS, '/t2': C })
  await runOnce(await firstState(), d, later(15))
  assert.deepEqual(d.sent, [
    { text: changePost(T, T, A, C), silent: false },
    { text: reminderPost({ start: 1110, end: 1380 }, 15), silent: false },
  ])
})

test('Telegram rejects the reminder: the next run in the window sends it', async () => {
  const r1 = await runOnce(await firstState(), deps(I1, ROWS, { sendFails: (t) => t.includes('⏰') }), later(15))
  assert.equal(r1.exitCode, 1)
  assert.deepEqual(r1.problems, ['telegram'])
  assert.deepEqual(r1.state.reminders, [])
  const d2 = deps(I1, ROWS)
  const r2 = await runOnce(r1.state, d2, later(20))
  assert.deepEqual(d2.sent, [{ text: reminderPost(IV, 10), silent: false }])
  assert.equal(r2.exitCode, 0)
})

test('a stale reminder that cannot be deleted is forgotten, and the run does not fail', async () => {
  const r1 = await runOnce(await firstState(), deps(I1, ROWS, { firstId: 201 }), later(15))
  const C = row([10, 11.5], [19, 22])
  const d2 = deps([...I1, item(T, '2026-12-07T18:18:00', '/t2')], { ...ROWS, '/t2': C }, { removeFails: true })
  const r2 = await runOnce(r1.state, d2, later(20))
  assert.deepEqual(r2.state.reminders, [])
  assert.equal(r2.exitCode, 0)
})

test('after an unreadable version, the reminder uses the last good row', async () => {
  const items = [...I1, item(T, '2026-12-07T18:05:00', '/t2')]
  const rows = { ...ROWS, '/t2': 'bad' }
  const r1 = await runOnce(await firstState(), deps(items, rows), later(5))
  const d = deps(items, rows)
  await runOnce(r1.state, d, later(15))
  assert.deepEqual(d.sent, [{ text: reminderPost(IV, 15), silent: false }])
})

test('reminders of yesterday are forgotten at midnight', async () => {
  const r1 = await runOnce(await firstState(), deps(I1, ROWS), later(15))
  const r2 = await runOnce(r1.state, deps(I1, ROWS), new Date('2026-12-07T22:05:00Z'))
  assert.deepEqual(r2.state.reminders, [])
})
