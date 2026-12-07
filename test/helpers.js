// Test helpers.

// '1' for the given half-hours [from, to) (hours, for example 15, 18.5), '0' elsewhere.
function row(...ranges) {
  const a = new Array(48).fill('0')
  for (const [from, to] of ranges) for (let i = from * 2; i < to * 2; i++) a[i] = '1'
  return a.join('')
}

module.exports = { row }
