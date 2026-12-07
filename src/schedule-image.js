// Reads the Volynoblenergo outage schedule image (PNG) into 12 subqueue rows of 48 half-hours.
// Pure JavaScript with no packages. Copied from the earlier Scriptable widget, where it was
// tested on real schedule images (see test/schedule-image.test.js).

// ---------------------------------------------------------------------------
// PNG reader
// ---------------------------------------------------------------------------
// Reads an 8-bit RGB or RGBA PNG that is not interlaced (the format of the Volynoblenergo
// images) and gives each pixel row to onRow(y, row, channels) as it is decoded. It keeps only two rows
// and a 64 KB window in memory, not the whole image (11.8 MB for 1750 × 2250).

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

// Code lengths -> a lookup table indexed by the next `bits` input bits. Entry = symbol << 4 | length.
function huffmanTable(lengths) {
  let bits = 0
  const count = new Uint16Array(16)
  for (const l of lengths) {
    count[l]++
    if (l > bits) bits = l
  }
  if (bits === 0) return { table: new Uint32Array(1), bits: 1 } // no codes: any read is an error
  count[0] = 0
  const next = new Uint16Array(16)
  for (let b = 1, code = 0; b <= 15; b++) {
    code = (code + count[b - 1]) << 1
    next[b] = code
  }
  const size = 1 << bits
  const table = new Uint32Array(size)
  for (let sym = 0; sym < lengths.length; sym++) {
    const l = lengths[sym]
    if (!l) continue
    let code = next[l]++
    let rev = 0
    for (let i = 0; i < l; i++) {
      rev = (rev << 1) | (code & 1)
      code >>= 1
    }
    for (let k = rev; k < size; k += 1 << l) table[k] = (sym << 4) | l
  }
  return { table, bits }
}

let FIXED_TABLES = null
function fixedTables() {
  if (!FIXED_TABLES) {
    const lit = new Array(288)
    for (let i = 0; i < 288; i++) lit[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8
    FIXED_TABLES = { lit: huffmanTable(lit), dist: huffmanTable(new Array(30).fill(5)) }
  }
  return FIXED_TABLES
}

function readPngRows(input, onRow) {
  const bytes = input instanceof Uint8Array ? input : Uint8Array.from(input)
  const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) throw new Error('Not a PNG file')
  const u32 = (p) => ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0

  let width = 0
  let height = 0
  let bpp = 0
  const parts = []
  let total = 0
  for (let p = 8; p + 8 <= bytes.length; ) {
    const len = u32(p)
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7])
    const d = p + 8
    if (d + len > bytes.length) throw new Error('PNG file is cut')
    if (type === 'IHDR') {
      width = u32(d)
      height = u32(d + 4)
      const depth = bytes[d + 8]
      const colorType = bytes[d + 9]
      if (depth !== 8 || (colorType !== 2 && colorType !== 6) || bytes[d + 12] !== 0) {
        throw new Error(`Unsupported PNG (depth ${depth}, colour type ${colorType})`)
      }
      bpp = colorType === 6 ? 4 : 3
    } else if (type === 'IDAT') {
      parts.push([d, len])
      total += len
    } else if (type === 'IEND') {
      break
    }
    p = d + len + 4
  }
  if (!width || !height || !total) throw new Error('PNG has no image data')
  const z = new Uint8Array(total)
  let o = 0
  for (const [s, n] of parts) {
    z.set(bytes.subarray(s, s + n), o)
    o += n
  }

  const stride = width * bpp + 1
  if (stride > 30000) throw new Error('PNG is too wide')
  inflateRows(z, stride, height, bpp, onRow)
  return { width, height, channels: bpp }
}

// zlib stream -> PNG rows. The deflate output goes into a 64 KB ring; each full row is
// unfiltered from the ring into `cur` and given to onRow.
// Speed matters: iOS runs widget scripts without a JIT compiler. So the script copies with
// the native fill / copyWithin / set where it can. In these images, 9 of 10 output bytes
// are runs of one repeated byte (deflate distance 1), and half of the rows are a copy of the
// row above: filter Up or Paeth with all bytes 0. To find these rows without a byte loop,
// the script keeps the output ranges that can have a byte that is not 0 (nzStart, nzEnd).
function inflateRows(z, stride, height, bpp, onRow) {
  if ((z[0] & 15) !== 8 || ((z[0] << 8) | z[1]) % 31 !== 0) throw new Error('Bad zlib header')
  const SIZE = 0x10000
  const MASK = SIZE - 1
  const win = new Uint8Array(SIZE)
  const n = stride - 1
  const raw = new Uint8Array(n)
  let prev = new Uint8Array(n)
  let cur = new Uint8Array(n)
  let out = 0
  let rowStart = 0
  let y = 0
  let nzStart = []
  let nzEnd = []
  let nzHead = 0
  const markNonZero = (from, to) => {
    const last = nzEnd.length - 1
    if (last >= nzHead && nzEnd[last] === from) nzEnd[last] = to
    else {
      nzStart.push(from)
      nzEnd.push(to)
    }
  }

  const flush = () => {
    while (y < height && out - rowStart >= stride) {
      const filter = win[rowStart & MASK]
      const first = rowStart + 1
      while (nzHead < nzEnd.length && nzEnd[nzHead] <= first) nzHead++
      if (nzHead > 4096) {
        nzStart = nzStart.slice(nzHead)
        nzEnd = nzEnd.slice(nzHead)
        nzHead = 0
      }
      const allZero = !(nzHead < nzStart.length && nzStart[nzHead] < rowStart + stride)
      const s = first & MASK
      if (allZero && (filter === 2 || filter === 4)) {
        // Up or Paeth with all bytes 0 gives the row above. (Paeth: the left and upper-left
        // pixels are then equal, so the predictor is "up" for every byte.)
        cur.set(prev)
      } else if (s + n <= SIZE) raw.set(win.subarray(s, s + n))
      else {
        raw.set(win.subarray(s), 0)
        raw.set(win.subarray(0, n - (SIZE - s)), SIZE - s)
      }
      if (allZero && (filter === 2 || filter === 4)) {
        // Done above.
      } else if (filter === 0) {
        cur.set(raw)
      } else if (filter === 1) {
        for (let i = 0; i < bpp; i++) cur[i] = raw[i]
        for (let i = bpp; i < n; i++) cur[i] = (raw[i] + cur[i - bpp]) & 255
      } else if (filter === 2) {
        for (let i = 0; i < n; i++) cur[i] = (raw[i] + prev[i]) & 255
      } else if (filter === 3) {
        for (let i = 0; i < bpp; i++) cur[i] = (raw[i] + (prev[i] >> 1)) & 255
        for (let i = bpp; i < n; i++) cur[i] = (raw[i] + ((cur[i - bpp] + prev[i]) >> 1)) & 255
      } else if (filter === 4) {
        // Paeth. For the first pixel, left and upper-left are 0, so the predictor is "up".
        for (let i = 0; i < bpp; i++) cur[i] = (raw[i] + prev[i]) & 255
        for (let i = bpp; i < n; i++) {
          const a = cur[i - bpp]
          const b = prev[i]
          const c = prev[i - bpp]
          let pa = b - c
          if (pa < 0) pa = -pa
          let pb = a - c
          if (pb < 0) pb = -pb
          let pc = a + b - c - c
          if (pc < 0) pc = -pc
          cur[i] = (raw[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255
        }
      } else {
        throw new Error(`Bad PNG filter ${filter}`)
      }
      onRow(y, cur, bpp)
      const t = prev
      prev = cur
      cur = t
      y++
      rowStart += stride
    }
  }

  let pos = 2
  let bitBuf = 0
  let bitCnt = 0
  const need = (k) => {
    while (bitCnt < k) {
      if (pos >= z.length + 4) throw new Error('Deflate data is cut')
      bitBuf |= (pos < z.length ? z[pos] : 0) << bitCnt
      pos++
      bitCnt += 8
    }
  }
  const bits = (k) => {
    need(k)
    const v = bitBuf & ((1 << k) - 1)
    bitBuf >>>= k
    bitCnt -= k
    return v
  }
  const decode = (h) => {
    need(h.bits)
    const e = h.table[bitBuf & ((1 << h.bits) - 1)]
    const l = e & 15
    if (!l) throw new Error('Bad deflate code')
    bitBuf >>>= l
    bitCnt -= l
    return e >> 4
  }

  let last = 0
  while (!last && y < height) {
    last = bits(1)
    const type = bits(2)
    if (type === 0) {
      bitBuf >>>= bitCnt & 7
      bitCnt -= bitCnt & 7
      const len = bits(16)
      if ((len ^ 0xffff) !== bits(16)) throw new Error('Bad stored block')
      for (let i = 0; i < len; i++) {
        const v = bits(8)
        if (v) markNonZero(out, out + 1)
        win[out & MASK] = v
        out++
        if (out - rowStart >= stride) flush()
      }
      continue
    }
    let lit
    let dist
    if (type === 1) {
      ;({ lit, dist } = fixedTables())
    } else if (type === 2) {
      const hlit = bits(5) + 257
      const hdist = bits(5) + 1
      const hclen = bits(4) + 4
      const cl = new Array(19).fill(0)
      for (let i = 0; i < hclen; i++) cl[CLEN_ORDER[i]] = bits(3)
      const clTable = huffmanTable(cl)
      const lengths = []
      while (lengths.length < hlit + hdist) {
        const sym = decode(clTable)
        if (sym < 16) lengths.push(sym)
        else if (sym === 16) {
          if (!lengths.length) throw new Error('Bad code lengths')
          const r = 3 + bits(2)
          const v = lengths[lengths.length - 1]
          for (let i = 0; i < r; i++) lengths.push(v)
        } else {
          const r = sym === 17 ? 3 + bits(3) : 11 + bits(7)
          for (let i = 0; i < r; i++) lengths.push(0)
        }
      }
      if (lengths.length > hlit + hdist) throw new Error('Bad code lengths')
      lit = huffmanTable(lengths.slice(0, hlit))
      dist = huffmanTable(lengths.slice(hlit))
    } else {
      throw new Error('Bad deflate block')
    }
    for (;;) {
      const sym = decode(lit)
      if (sym < 256) {
        if (sym) markNonZero(out, out + 1)
        win[out & MASK] = sym
        out++
      } else if (sym === 256) {
        break
      } else {
        const li = sym - 257
        if (li >= 29) throw new Error('Bad length code')
        const len = LEN_BASE[li] + (LEN_EXTRA[li] ? bits(LEN_EXTRA[li]) : 0)
        const di = decode(dist)
        if (di >= 30) throw new Error('Bad distance code')
        const d = DIST_BASE[di] + (DIST_EXTRA[di] ? bits(DIST_EXTRA[di]) : 0)
        if (d > out) throw new Error('Bad distance')
        const dst = out & MASK
        const src = (out - d) & MASK
        if (d === 1 && dst + len <= SIZE) win.fill(win[src], dst, dst + len)
        else if (d >= len && dst + len <= SIZE && src + len <= SIZE) win.copyWithin(dst, src, src + len)
        else for (let i = 0; i < len; i++) win[(dst + i) & MASK] = win[(src + i) & MASK]
        // A run of distance 1 repeats one known byte. In other copies, mark each byte that is
        // not 0, because a copy often starts at a filter byte and goes on with 0 bytes.
        if (d === 1) {
          if (win[src]) markNonZero(out, out + len)
        } else {
          for (let i = 0; i < len; i++) if (win[(dst + i) & MASK]) markNonZero(out + i, out + i + 1)
        }
        out += len
      }
      if (out - rowStart >= stride) flush()
    }
  }
  flush()
  if (y < height) throw new Error('PNG image data is cut')
}

// ---------------------------------------------------------------------------
// Volynoblenergo schedule image -> 12 subqueues × 48 half-hours
// ---------------------------------------------------------------------------
// The image has two tables, 00:00–12:00 and 12:00–24:00. Each has a header row and 12 rows
// (subqueues 1.1 … 6.2); the columns are «Черга», «Підчерга» and 24 half-hours. The cells
// have two colours, power (light) and no power (dark), and white lines between them.
// The script finds the cells from the colours, not from fixed pixel positions, and stops
// with an error when the table does not have this shape.

const GROUPS = ['1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2', '6.1', '6.2']
const PX_OTHER = 0
const PX_ON = 1 // «наявне електропостачання» (185, 200, 215)
const PX_OFF = 2 // «відсутнє електропостачання» (68, 110, 155)
const COLOR_TOLERANCE = 24

function pixelClass(r, g, b) {
  const t = COLOR_TOLERANCE
  if (Math.abs(r - 185) <= t && Math.abs(g - 200) <= t && Math.abs(b - 215) <= t) return PX_ON
  if (Math.abs(r - 68) <= t && Math.abs(g - 110) <= t && Math.abs(b - 155) <= t) return PX_OFF
  return PX_OTHER
}

// pixelClass for every colour, in bins of 8 × 8 × 8 levels: one table read per pixel is
// much faster than the comparisons without a JIT.
let CLASS_TABLE = null
function classTable() {
  if (!CLASS_TABLE) {
    CLASS_TABLE = new Uint8Array(32768)
    for (let k = 0; k < 32768; k++) CLASS_TABLE[k] = pixelClass(((k >> 10) << 3) + 4, (((k >> 5) & 31) << 3) + 4, ((k & 31) << 3) + 4)
  }
  return CLASS_TABLE
}

// Runs of indexes where values[i] >= threshold: [{ start, end }], end not included.
function runsAbove(values, threshold) {
  const runs = []
  let start = -1
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && values[i] >= threshold
    if (on && start < 0) start = i
    else if (!on && start >= 0) {
      runs.push({ start, end: i })
      start = -1
    }
  }
  return runs
}

const median = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const sameSize = (runs, tol) => {
  const m = median(runs.map((r) => r.end - r.start))
  return runs.every((r) => Math.abs(r.end - r.start - m) <= m * tol)
}

// The class map keeps every 4th pixel of each row (the cells are 50 px wide or more).
// The column profile needs every pixel of a row, but only every 4th row.
const MAP_STEP = 4
const COUNT_STEP = 4

// PNG bytes -> { '1.1': '000…111…', … }: 48 characters per subqueue, one for each half-hour
// from 00:00. '0' = power, '1' = no power, '?' = a cell of an unknown colour.
function readScheduleImage(bytes) {
  const table = classTable()
  let map = null
  let colCount = null
  let width = 0
  readPngRows(bytes, (y, row, channels) => {
    if (!map) {
      width = row.length / channels
      map = []
      colCount = new Uint32Array(width)
    }
    const line = new Uint8Array(Math.ceil(width / MAP_STEP))
    const step = channels * MAP_STEP
    for (let x = 0, i = 0; i < row.length; x++, i += step) line[x] = table[((row[i] >> 3) << 10) | ((row[i + 1] >> 3) << 5) | (row[i + 2] >> 3)]
    map.push(line)
    if (y % COUNT_STEP === 0) {
      for (let x = 0, i = 0; x < width; x++, i += channels) {
        if (table[((row[i] >> 3) << 10) | ((row[i + 1] >> 3) << 5) | (row[i + 2] >> 3)]) colCount[x]++
      }
    }
  })
  if (!map) throw new Error('PNG has no rows')
  return readGrid(map, colCount, width)
}

function readGrid(map, colCount, width) {
  const height = map.length
  const at = (x, y) => map[y][Math.floor(x / MAP_STEP)]
  const isCell = (x, y) => at(x, y) !== PX_OTHER

  // Columns: the cell colours fill a table column from top to bottom, white lines separate them.
  let max = 0
  for (let x = 0; x < width; x++) if (colCount[x] > max) max = colCount[x]
  const cols = runsAbove(colCount, max * 0.5).filter((r) => r.end - r.start >= 8)
  if (cols.length !== 26) throw new Error(`Schedule table: ${cols.length} columns, expected 26`)
  const time = cols.slice(2)
  if (!sameSize(time, 0.2)) throw new Error('Schedule table: the half-hour columns differ in width')

  // Rows: the lines where the half-hour columns are all cell colours. Header cells have
  // white text, so they give only short pieces; the 24 subqueue rows are the tall runs.
  const probes = []
  for (const c of time) {
    const w = c.end - c.start
    probes.push(c.start + Math.floor(w * 0.25), c.start + Math.floor(w * 0.5), c.start + Math.floor(w * 0.75))
  }
  const rowShare = new Float64Array(height)
  for (let y = 0; y < height; y++) {
    let k = 0
    for (const x of probes) if (isCell(x, y)) k++
    rowShare[y] = k / probes.length
  }
  let rows = runsAbove(rowShare, 0.95)
  const tallest = Math.max(0, ...rows.map((r) => r.end - r.start))
  rows = rows.filter((r) => r.end - r.start >= tallest * 0.6)
  if (rows.length !== 24) throw new Error(`Schedule table: ${rows.length} rows, expected 24`)
  if (!sameSize(rows, 0.2)) throw new Error('Schedule table: the rows differ in height')

  // Each cell: sample a 5 × 5 grid in its middle part.
  const out = {}
  GROUPS.forEach((g, r) => {
    let s = ''
    for (let half = 0; half < 2; half++) {
      const row = rows[half * 12 + r]
      for (const col of time) {
        let on = 0
        let off = 0
        for (let a = 1; a <= 5; a++) {
          for (let b = 1; b <= 5; b++) {
            const x = Math.floor(col.start + ((col.end - col.start) * (0.2 + 0.1 * a)))
            const y = Math.floor(row.start + ((row.end - row.start) * (0.2 + 0.1 * b)))
            const c = at(x, y)
            if (c === PX_ON) on++
            else if (c === PX_OFF) off++
          }
        }
        s += on >= 20 ? '0' : off >= 20 ? '1' : '?'
      }
    }
    out[g] = s
  })
  return out
}

module.exports = { readPngRows, readScheduleImage, GROUPS }
