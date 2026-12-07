// When to post for one day (spec 6.2).
const test = require('node:test')
const assert = require('node:assert/strict')
const { decideDay } = require('../src/decide.js')
const { dayPost, changePost } = require('../src/messages.js')
const { row } = require('./helpers.js')

const T = '2026-12-07'
const M = '2026-12-08'
const A = row([10, 11.5], [18.5, 22])
const posted = (r) => ({ row: r, posted: true })

test('first time posts the day', () => {
  assert.deepEqual(decideDay(undefined, A, { ymd: M, todayYmd: T, nowMinutes: 1200 }), { kind: 'new', text: dayPost(M, T, A) })
})

test('not posted yet (after an unreadable first version) posts the day', () => {
  assert.equal(decideDay({ row: null, posted: false }, A, { ymd: T, todayYmd: T, nowMinutes: 600 }).kind, 'new')
})

test('same row gives nothing', () => {
  assert.deepEqual(decideDay(posted(A), A, { ymd: M, todayYmd: T, nowMinutes: 1200 }), { kind: null, text: null })
})

test('tomorrow: any change posts', () => {
  const r = row([9, 11.5], [18.5, 22])
  assert.deepEqual(decideDay(posted(A), r, { ymd: M, todayYmd: T, nowMinutes: 1200 }), { kind: 'change', text: changePost(M, T, A, r) })
})

test('today: a change only before now gives nothing', () => {
  assert.equal(decideDay(posted(A), row([9, 11.5], [18.5, 22]), { ymd: T, todayYmd: T, nowMinutes: 900 }).kind, null)
})

test('today: a change after now posts', () => {
  assert.equal(decideDay(posted(A), row([10, 11.5], [18, 22]), { ymd: T, todayYmd: T, nowMinutes: 900 }).kind, 'change')
})

test('today: the cell that holds "now" still counts', () => {
  const before = posted(row([10, 11.5]))
  assert.equal(decideDay(before, row([10, 11]), { ymd: T, todayYmd: T, nowMinutes: 689 }).kind, 'change')
  assert.equal(decideDay(before, row([10, 11]), { ymd: T, todayYmd: T, nowMinutes: 690 }).kind, null)
})
