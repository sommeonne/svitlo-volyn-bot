// The archive client, with a fake fetch.
const test = require('node:test')
const assert = require('node:assert/strict')
const { fetchArchive, fetchImage, latestItem } = require('../src/archive.js')

// A fake fetch: answers in order and records the calls.
function fakeFetch(answers) {
  const calls = []
  const fn = async (url, opts) => {
    calls.push({ url, opts })
    const a = answers[calls.length - 1]
    return {
      ok: a.status >= 200 && a.status < 300,
      status: a.status,
      json: async () => a.body,
      arrayBuffer: async () => Uint8Array.from(a.body).buffer,
    }
  }
  fn.calls = calls
  return fn
}

test('fetchArchive follows the next page', async () => {
  const a = { id: 1 }
  const b = { id: 2 }
  const f = fakeFetch([
    { status: 200, body: { 'hydra:member': [a], 'hydra:view': { 'hydra:next': '/api/archive_gpv_graphs?page=2' } } },
    { status: 200, body: { 'hydra:member': [b] } },
  ])
  assert.deepEqual(await fetchArchive('2026-12-06', '2026-12-09', f), [a, b])
  assert.equal(f.calls[0].url, 'https://api-voe-poweron.inneti.net/api/archive_gpv_graphs?dateGraph%5Bafter%5D=2026-12-06&dateGraph%5Bbefore%5D=2026-12-09')
  assert.equal(f.calls[1].url, 'https://api-voe-poweron.inneti.net/api/archive_gpv_graphs?page=2')
  assert.equal(f.calls[0].opts.headers.Accept, 'application/ld+json')
})

test('fetchArchive rejects a bad answer', async () => {
  await assert.rejects(fetchArchive('2026-12-06', '2026-12-09', fakeFetch([{ status: 503, body: {} }])), /HTTP 503/)
  await assert.rejects(fetchArchive('2026-12-06', '2026-12-09', fakeFetch([{ status: 200, body: {} }])), /unknown answer/)
})

const PNG = [137, 80, 78, 71, 13, 10, 26, 10]

test('fetchImage returns the bytes', async () => {
  const f = fakeFetch([{ status: 200, body: [...PNG, 1, 2, 3] }])
  assert.deepEqual(await fetchImage('/media/x.png', f), new Uint8Array([...PNG, 1, 2, 3]))
  assert.equal(f.calls[0].url, 'https://api-voe-poweron.inneti.net/media/x.png')
  await assert.rejects(fetchImage('/media/x.png', fakeFetch([{ status: 404, body: [] }])), /HTTP 404/)
})

test('latestItem picks the newest revision of the day', () => {
  const items = [
    { id: 779, dateGraph: '2026-12-07T00:00:00+00:00', dateCreate: '2026-12-06T20:53:11+00:00', imageUrl: { contentUrl: '/a.png' } },
    { id: 784, dateGraph: '2026-12-07T00:00:00+00:00', dateCreate: '2026-12-07T18:39:06+00:00', imageUrl: { contentUrl: '/c.png' } },
    { id: 781, dateGraph: '2026-12-07T00:00:00+00:00', dateCreate: '2026-12-07T12:27:39+00:00', imageUrl: { contentUrl: '/b.png' } },
    { id: 790, dateGraph: '2026-12-08T00:00:00+00:00', dateCreate: '2026-12-07T21:00:00+00:00', imageUrl: { contentUrl: '/d.png' } },
  ]
  assert.equal(latestItem(items, '2026-12-07').imageUrl.contentUrl, '/c.png')
  assert.equal(latestItem(items, '2026-12-08').imageUrl.contentUrl, '/d.png')
  assert.equal(latestItem(items, '2026-12-09'), null)
})

test('fetchImage rejects a body that is not a PNG', async () => {
  // For example a maintenance page with HTTP 200: a load error (retried), not an unreadable schedule.
  const html = [...Buffer.from('<!DOCTYPE html><html>')]
  await assert.rejects(fetchImage('/media/x.png', fakeFetch([{ status: 200, body: html }])), /not a PNG/)
})
