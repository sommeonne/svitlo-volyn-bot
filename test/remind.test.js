// Reminder rules: when an outage gets a reminder, and when a sent reminder is wrong after a change.
const test = require('node:test')
const assert = require('node:assert/strict')
const { dueOutages, staleReminders } = require('../src/remind.js')
const { row } = require('./helpers.js')

const R = { day: '2026-12-07', start: 600, end: 690, messageId: 5 } // reminder for 10:00 – 11:30

test('an outage is due from 15 to 5 minutes before it starts', () => {
  const r = row([10, 11.5])
  assert.deepEqual(dueOutages(r, [], 585), [{ start: 600, end: 690 }])
  assert.deepEqual([584, 585, 590, 595, 596].map((m) => dueOutages(r, [], m).length), [0, 1, 1, 1, 0])
})

test('an outage with a reminder is not due again', () => {
  assert.deepEqual(dueOutages(row([10, 11.5]), [R], 590), [])
})

test('a reminder for a different outage does not block', () => {
  assert.deepEqual(dueOutages(row([10, 12]), [R], 590), [{ start: 600, end: 720 }])
})

test('no reminder from 23:00 to 07:00', () => {
  assert.deepEqual(dueOutages(row([7, 9]), [], 405), []) // 07:00 outage at 06:45
  assert.deepEqual(dueOutages(row([7, 9]), [], 415), []) // 07:00 outage at 06:55
  assert.deepEqual(dueOutages(row([23.5, 24]), [], 1395), []) // 23:30 outage at 23:15
  assert.deepEqual(dueOutages(row([23, 24]), [], 1365), [{ start: 1380, end: 1440 }]) // 23:00 outage at 22:45
})

test('a reminder is stale when its outage moved, got longer or shorter, or went away before it started', () => {
  for (const r of [row([10.5, 12]), row([10, 12]), row([10, 11]), row()]) assert.deepEqual(staleReminders(r, [R], 590), [R])
})

test('a reminder stays when its outage is unchanged', () => {
  assert.deepEqual(staleReminders(row([10, 11.5], [19, 22]), [R], 590), [])
})

test('a reminder for an outage that already started stays', () => {
  assert.deepEqual(staleReminders(row([10, 12]), [R], 600), [])
})
