// Post texts (Telegram HTML). The exact strings are the approved format (variant A).
const test = require('node:test')
const assert = require('node:assert/strict')
const { dayPost, changePost, pairChanges, isQuiet, reminderPost } = require('../src/messages.js')
const { row } = require('./helpers.js')

test('dayPost with outages', () => {
  assert.equal(
    dayPost('2026-12-08', '2026-12-07', row([10, 11.5], [18.5, 22])),
    '<b>⚡ Завтра, вт 08.12</b>\nСвітло буде відсутнє:\n<blockquote><b>10:00 – 11:30</b>\n<b>18:30 – 22:00</b></blockquote>',
  )
})

test('dayPost without outages', () => {
  assert.equal(dayPost('2026-12-08', '2026-12-07', row()), '<b>✅ Завтра, вт 08.12 — без відключень</b>')
})

test('an outage to midnight ends at 24:00', () => {
  const t = dayPost('2026-12-07', '2026-12-07', row([22, 24]))
  assert.ok(t.includes('<b>22:00 – 24:00</b>'), t)
  assert.ok(!t.includes('год без світла'), t)
})

test('changePost: one interval moved', () => {
  assert.equal(
    changePost('2026-12-07', '2026-12-07', row([10, 11.5], [18.5, 22]), row([10, 11.5], [19, 22])),
    '<b>🔄 Сьогодні, пн 07.12 — графік змінено</b>\nСвітло буде відсутнє:\n<blockquote><b>10:00 – 11:30</b>\n<b>19:00 – 22:00</b>  <s>18:30 – 22:00</s></blockquote>',
  )
})

test('changePost: removed and added', () => {
  assert.equal(
    changePost('2026-12-07', '2026-12-07', row([10, 11.5], [18.5, 22]), row([18.5, 22], [23, 24])),
    '<b>🔄 Сьогодні, пн 07.12 — графік змінено</b>\nСвітло буде відсутнє:\n<blockquote><s>10:00 – 11:30</s>\n<b>18:30 – 22:00</b>\n<b>23:00 – 24:00</b></blockquote>',
  )
})

test('changePost: no outages any more', () => {
  assert.equal(
    changePost('2026-12-07', '2026-12-07', row([10, 11.5]), row()),
    '<b>🔄 Сьогодні, пн 07.12 — графік змінено</b>\n<blockquote><s>10:00 – 11:30</s></blockquote>\n\n<i>без відключень</i>',
  )
})

test('pairChanges: one interval split in two', () => {
  assert.deepEqual(pairChanges([{ start: 600, end: 900 }], [{ start: 600, end: 690 }, { start: 780, end: 900 }]), [
    { now: { start: 600, end: 690 }, was: null },
    { now: null, was: { start: 600, end: 900 } },
    { now: { start: 780, end: 900 }, was: null },
  ])
})

test('isQuiet edges', () => {
  assert.deepEqual([1379, 1380, 419, 420].map(isQuiet), [false, true, true, false])
})

test('reminderPost', () => {
  assert.equal(reminderPost({ start: 600, end: 690 }, 15), '<b>⏰ Через 15 хв відключення</b>\n<blockquote><b>10:00 – 11:30</b></blockquote>')
})
