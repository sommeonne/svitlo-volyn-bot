// The Volynoblenergo schedule archive: the list of schedule versions and their images.
// The archive keeps every version of every day's schedule as a PNG image.

const API_BASE = 'https://api-voe-poweron.inneti.net'
const TIMEOUT_MS = 20000
const MAX_PAGES = 5
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

// All archive items for the days fromYmd..toYmd (inclusive). 30 items a page, newest first.
async function fetchArchive(fromYmd, toYmd, fetchFn = fetch) {
  const items = []
  let url = `${API_BASE}/api/archive_gpv_graphs?dateGraph%5Bafter%5D=${fromYmd}&dateGraph%5Bbefore%5D=${toYmd}`
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const res = await fetchFn(url, { headers: { Accept: 'application/ld+json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) throw new Error(`Archive: HTTP ${res.status}`)
    const json = await res.json()
    const member = json && json['hydra:member']
    if (!Array.isArray(member)) throw new Error('Archive: unknown answer')
    items.push(...member)
    const next = json['hydra:view'] && json['hydra:view']['hydra:next']
    url = next ? API_BASE + next : null
  }
  return items
}

// The bytes of a schedule image ('/media/2026/12/…_GPV.png').
// A body that is not a PNG (for example a maintenance page) is a load error, so it is retried.
async function fetchImage(contentUrl, fetchFn = fetch) {
  const res = await fetchFn(API_BASE + contentUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Image: HTTP ${res.status}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('Image: not a PNG')
  return bytes
}

// The archive items of one day -> the newest revision (the newest dateCreate), or null.
// dateGraph is the day of the schedule ('2026-12-07T00:00:00+00:00').
function latestItem(items, ymd) {
  let best = null
  for (const it of items || []) {
    if (!it || typeof it.dateGraph !== 'string' || it.dateGraph.slice(0, 10) !== ymd) continue
    if (!it.imageUrl || typeof it.imageUrl.contentUrl !== 'string') continue
    if (!best || String(it.dateCreate) > String(best.dateCreate) || (it.dateCreate === best.dateCreate && it.id > best.id)) best = it
  }
  return best
}

module.exports = { API_BASE, fetchArchive, fetchImage, latestItem }
