// The state file.
const test = require('node:test')
const assert = require('node:assert/strict')
const { emptyState, parseState } = require('../src/state.js')

test('no state file gives an empty state', () => {
  assert.deepEqual(parseState(null), emptyState())
  assert.deepEqual(emptyState(), { version: 1, days: {}, downSince: null, reported: [], posts: [], keepaliveAt: null, reminders: [] })
})

test('a broken state file is an error', () => {
  assert.throws(() => parseState('{'), /not valid JSON/)
})

test('missing fields take the empty values', () => {
  assert.deepEqual(parseState('{"version":1,"days":{}}').reported, [])
  assert.deepEqual(parseState('{"version":1,"days":{}}').reminders, [])
})
