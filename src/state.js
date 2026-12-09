// The bot's memory, kept in state.json and committed to the repo by the workflow.
//
// days[ymd]   = { url, created, row, posted, unreadable, messageId } for today and tomorrow:
//               the last version read, its archive time, the last good 6.2 row (or null),
//               whether the day was posted, whether the last version could not be read,
//               and the Telegram message ID of the day's current post (deleted when it is replaced).
// downSince   = when the archive or an image first failed to load (ISO), or null.
// reported    = lasting problems already reported by a failed run ('archive', 'telegram', 'unreadable').
// posts       = the last 50 posts: { at, day, kind: 'new' | 'change' | 'none', delayMin }.
// keepaliveAt = changes at least weekly, so the bot commits and GitHub keeps the schedule on.
// reminders  = the reminders sent today: { day, start, end, messageId } (start and end in minutes since midnight).

function emptyState() {
  return { version: 1, days: {}, downSince: null, reported: [], posts: [], keepaliveAt: null, reminders: [] }
}

// text: the content of state.json, or null when there is no file.
function parseState(text) {
  if (text == null) return emptyState()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('state.json is not valid JSON')
  }
  return { ...emptyState(), ...data }
}

module.exports = { emptyState, parseState }
