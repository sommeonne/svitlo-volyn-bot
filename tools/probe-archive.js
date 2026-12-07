// Throwaway check: does the Volynoblenergo schedule archive answer from this machine?
// Prints the answer of the archive list and of the newest schedule image. No secrets.
// Usage: node tools/probe-archive.js
const API = 'https://api-voe-poweron.inneti.net'
const kyivYmd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(d)

async function get(url, accept) {
  const t = Date.now()
  const res = await fetch(url, { headers: accept ? { Accept: accept } : {}, signal: AbortSignal.timeout(20000) })
  const body = Buffer.from(await res.arrayBuffer())
  const h = (k) => res.headers.get(k) || '-'
  console.log(`${res.status} ${Date.now() - t} ms  server=${h('server')} cf-cache-status=${h('cf-cache-status')} type=${h('content-type')} bytes=${body.length}  ${url}`)
  return { res, body }
}

async function main() {
  const today = kyivYmd(new Date())
  const tomorrow = kyivYmd(new Date(Date.now() + 86400000))
  const list = await get(`${API}/api/archive_gpv_graphs?dateGraph%5Bafter%5D=${today}&dateGraph%5Bbefore%5D=${tomorrow}`, 'application/ld+json')
  if (!list.res.ok) {
    console.log(list.body.toString('utf8').slice(0, 600))
    process.exit(1)
  }
  const json = JSON.parse(list.body.toString('utf8'))
  const items = json['hydra:member'] || []
  console.log(`items=${items.length} totalItems=${json['hydra:totalItems']}`)
  for (const it of items.slice(0, 5)) console.log(`  ${it.dateGraph.slice(0, 10)}  created ${it.dateCreate}  ${it.imageUrl && it.imageUrl.contentUrl}`)
  const first = items.find((it) => it.imageUrl && it.imageUrl.contentUrl)
  if (!first) {
    console.log('No image to check.')
    return
  }
  const img = await get(API + first.imageUrl.contentUrl)
  const png = img.body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  console.log(`PNG signature: ${png ? 'yes' : 'NO'}`)
  if (!img.res.ok || !png) process.exit(1)
}

main().catch((e) => {
  console.error('FAILED:', e && (e.cause || e))
  process.exit(1)
})
