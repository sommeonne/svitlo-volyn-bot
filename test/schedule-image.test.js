// The schedule image reader: the PNG decoder and the table reader, on real schedule images.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const S = require('../src/schedule-image.js')
const { row } = require('./helpers.js')

const fixture = (name) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', name)))

// Read by eye from test/fixtures/gpv-2026-12-07.png (revision of 18:39).
const EXPECTED_2026_12_07 = {
  '1.1': row([15, 18.5]),
  '1.2': row([13, 18.5]),
  '2.1': row([13, 18.5]),
  '2.2': row([15, 18.5]),
  '3.1': row([11.5, 15]),
  '3.2': row([11.5, 15], [22, 24]),
  '4.1': row([11.5, 17], [22, 24]),
  '4.2': row([11.5, 17], [22, 24]),
  '5.1': row([8, 11.5], [17, 17.5], [18.5, 22]),
  '5.2': row([8, 11.5], [18.5, 19]),
  '6.1': row([8, 11.5], [17, 17.5], [18.5, 19]),
  '6.2': row([10, 11.5], [18.5, 22]),
}

// Read by eye from test/fixtures/gpv-2025-12-03.png (an older, wider layout: 1920 px).
const EXPECTED_2025_12_03 = {
  '1.1': row([8, 9], [15, 16]),
  '1.2': row([12.5, 15]),
  '2.1': row([6, 7.5], [12.5, 15]),
  '2.2': row([6, 9], [15, 16]),
  '3.1': row([10, 11], [19.5, 21.5]),
  '3.2': row([9, 12.5]),
  '4.1': row([9, 12]),
  '4.2': row([10, 12.5]),
  '5.1': row(),
  '5.2': row(),
  '6.1': row([16, 19.5]),
  '6.2': row([16, 17.5]),
}

// A simple reference decoder (Node zlib + PNG unfilter) to check the streaming decoder.
function referenceRows(bytes) {
  const buf = Buffer.from(bytes)
  let p = 8
  let width, height, bpp
  const idat = []
  while (p < buf.length) {
    const len = buf.readUInt32BE(p)
    const type = buf.toString('latin1', p + 4, p + 8)
    if (type === 'IHDR') {
      width = buf.readUInt32BE(p + 8)
      height = buf.readUInt32BE(p + 12)
      bpp = buf[p + 17] === 6 ? 4 : 3
    } else if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len))
    p += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const n = width * bpp
  const rows = []
  let prev = new Uint8Array(n)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (n + 1)]
    const src = raw.subarray(y * (n + 1) + 1, (y + 1) * (n + 1))
    const cur = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0
      const b = prev[i]
      const c = i >= bpp ? prev[i - bpp] : 0
      let pred = 0
      if (f === 1) pred = a
      else if (f === 2) pred = b
      else if (f === 3) pred = (a + b) >> 1
      else if (f === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[i] = (src[i] + pred) & 255
    }
    rows.push(cur)
    prev = cur
  }
  return rows
}

test('the streaming PNG decoder gives the same pixels as zlib', () => {
  for (const name of fs.readdirSync(path.join(__dirname, 'fixtures')).filter((f) => f.endsWith('.png'))) {
    const bytes = fixture(name)
    const ref = referenceRows(bytes)
    let count = 0
    const info = S.readPngRows(bytes, (y, r) => {
      assert.ok(Buffer.from(r).equals(Buffer.from(ref[y])), `${name}: row ${y} differs`)
      count++
    })
    assert.equal(count, ref.length)
    assert.equal(info.height, ref.length)
  }
})

test('the PNG decoder accepts a plain Array (not only a Uint8Array)', () => {
  const bytes = Array.from(fixture('gpv-2026-02-12.png'))
  const info = S.readPngRows(bytes, () => {})
  assert.deepEqual(info, { width: 1750, height: 2250, channels: 3 })
})

test('reads the schedule of 07.12.2026 (current layout)', () => {
  assert.deepEqual(S.readScheduleImage(fixture('gpv-2026-12-07.png')), EXPECTED_2026_12_07)
})

test('reads the schedule of 03.12.2025 (older, wider layout)', () => {
  assert.deepEqual(S.readScheduleImage(fixture('gpv-2025-12-03.png')), EXPECTED_2025_12_03)
})

test('a day with no outages (12.02.2026) reads as power for every subqueue', () => {
  const rows = S.readScheduleImage(fixture('gpv-2026-02-12.png'))
  assert.deepEqual(Object.keys(rows), S.GROUPS)
  for (const g of S.GROUPS) assert.equal(rows[g], row(), g)
})

test('other images read with no unknown cells', () => {
  for (const name of ['gpv-2026-12-06.png', 'gpv-2026-10-20.png']) {
    const rows = S.readScheduleImage(fixture(name))
    for (const g of S.GROUPS) assert.match(rows[g], /^[01]{48}$/, `${name} ${g}`)
  }
})

// A PNG (8-bit RGB) of one colour. The CRCs are zero: the decoder does not check them.
function plainPng(width, height, [r, g, b]) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    return Buffer.concat([head, data, Buffer.alloc(4)])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set([r, g, b], y * (width * 3 + 1) + 1 + x * 3)
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

test('an image that is not a schedule table gives an error, not a schedule', () => {
  assert.throws(() => S.readScheduleImage(plainPng(40, 30, [255, 255, 255])), /columns/)
  assert.throws(() => S.readScheduleImage(plainPng(40, 30, [185, 200, 215])), /columns/)
  assert.throws(() => S.readScheduleImage(new Uint8Array([1, 2, 3])), /Not a PNG/)
  const cut = fixture('gpv-2026-12-07.png').subarray(0, 60000)
  assert.throws(() => S.readScheduleImage(cut), /cut/)
})
