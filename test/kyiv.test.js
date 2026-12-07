// Kyiv dates and times: the runners use UTC, the schedule uses Kyiv time.
const test = require('node:test')
const assert = require('node:assert/strict')
const { kyivNow, addDaysYmd, dayLabel, archiveTimeToDate } = require('../src/kyiv.js')

test('kyivNow in winter and summer', () => {
  assert.deepEqual(kyivNow(new Date('2026-12-07T19:07:30Z')), { ymd: '2026-12-07', minutes: 21 * 60 + 7 })
  assert.deepEqual(kyivNow(new Date('2026-07-07T21:30:00Z')), { ymd: '2026-07-08', minutes: 30 })
  assert.deepEqual(kyivNow(new Date('2026-12-07T22:00:00Z')), { ymd: '2026-12-08', minutes: 0 })
})

test('kyivNow across a DST change', () => {
  assert.deepEqual(kyivNow(new Date('2026-10-25T00:30:00Z')), { ymd: '2026-10-25', minutes: 3 * 60 + 30 })
  assert.deepEqual(kyivNow(new Date('2026-10-25T01:30:00Z')), { ymd: '2026-10-25', minutes: 3 * 60 + 30 })
  assert.deepEqual(kyivNow(new Date('2027-03-28T01:30:00Z')), { ymd: '2027-03-28', minutes: 4 * 60 + 30 })
})

test('addDaysYmd over month and year ends', () => {
  assert.equal(addDaysYmd('2026-12-31', 1), '2027-01-01')
  assert.equal(addDaysYmd('2027-03-01', -1), '2027-02-28')
})

test('dayLabel', () => {
  assert.equal(dayLabel('2026-12-07', '2026-12-07'), 'Сьогодні, пн 07.12')
  assert.equal(dayLabel('2026-12-08', '2026-12-07'), 'Завтра, вт 08.12')
})

test('archiveTimeToDate reads Kyiv wall time', () => {
  assert.equal(archiveTimeToDate('2026-12-07T18:39:06+00:00').toISOString(), '2026-12-07T16:39:06.000Z')
  assert.equal(archiveTimeToDate('2026-07-07T18:39:06+00:00').toISOString(), '2026-07-07T15:39:06.000Z')
})

test('archiveTimeToDate across a DST change', () => {
  assert.equal(archiveTimeToDate('2026-10-25T02:00:00+00:00').toISOString(), '2026-10-24T23:00:00.000Z')
  assert.equal(archiveTimeToDate('2026-10-25T12:00:00+00:00').toISOString(), '2026-10-25T10:00:00.000Z')
  assert.equal(archiveTimeToDate('2027-03-28T12:00:00+00:00').toISOString(), '2027-03-28T09:00:00.000Z')
})
