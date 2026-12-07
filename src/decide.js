// Decides whether a new 6.2 row for one day gives a post, and which text.

const { dayPost, changePost } = require('./messages.js')

// prev: state.days[ymd] or undefined ({ row, posted, … }). ctx: { ymd, todayYmd, nowMinutes }.
// Today, only a change in a half-hour that ends after "now" counts: nobody can act on the past.
function decideDay(prev, row, ctx) {
  const { ymd, todayYmd, nowMinutes } = ctx
  if (!prev || !prev.posted) return { kind: 'new', text: dayPost(ymd, todayYmd, row) }
  const from = ymd === todayYmd ? Math.floor(nowMinutes / 30) : 0
  if (String(prev.row).slice(from) === row.slice(from)) return { kind: null, text: null }
  return { kind: 'change', text: changePost(ymd, todayYmd, prev.row, row) }
}

module.exports = { decideDay }
