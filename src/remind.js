// Reminders about 15 minutes before each outage of today.
// Reminder = { day, start, end, messageId }: the outage it announced (minutes since Kyiv midnight).

const { rowToIntervals, isQuiet } = require('./messages.js')

// A run sends the reminder from 15 to 5 minutes before the start, so one failed run does not lose it.
const REMIND_FROM_MIN = 15
const REMIND_TO_MIN = 5

const sameOutage = (a, b) => a.start === b.start && a.end === b.end

// The outages of the row that need a reminder now. None from 23:00 to 07:00.
function dueOutages(row, reminders, nowMinutes) {
  if (isQuiet(nowMinutes)) return []
  return rowToIntervals(row).filter(
    (iv) =>
      iv.start - REMIND_FROM_MIN <= nowMinutes &&
      nowMinutes <= iv.start - REMIND_TO_MIN &&
      !reminders.some((r) => sameOutage(r, iv)),
  )
}

// The reminders whose outage has not started and is not in the row any more (moved, changed or removed).
function staleReminders(row, reminders, nowMinutes) {
  const ivs = rowToIntervals(row)
  return reminders.filter((r) => r.start > nowMinutes && !ivs.some((iv) => sameOutage(r, iv)))
}

module.exports = { dueOutages, staleReminders }
