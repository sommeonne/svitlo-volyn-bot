// Runs the bot once: reads the archive, posts what is new for subqueue 6.2, saves the state.
// Env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID (GitHub secrets),
//      DRY_RUN=1 (print the posts, do not send), STATE_FILE (default: state.json in the repo).
// Exit code 1 = a new problem (GitHub then e-mails the owner).
const fs = require('node:fs')
const path = require('node:path')
const { fetchArchive, fetchImage } = require('../src/archive.js')
const { sendMessage, deleteMessage } = require('../src/telegram.js')
const { parseState } = require('../src/state.js')
const { runOnce, readRow62 } = require('../src/run.js')

async function main() {
  const dryRun = process.env.DRY_RUN === '1'
  const token = process.env.TELEGRAM_BOT_TOKEN
  const chatId = process.env.TELEGRAM_CHANNEL_ID
  if (!dryRun && (!token || !chatId)) {
    console.error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL_ID')
    process.exitCode = 1
    return
  }
  const file = process.env.STATE_FILE || path.join(__dirname, '..', 'state.json')
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  const send = dryRun
    ? async (text, { silent }) => console.log(`--- post (silent: ${silent}) ---\n${text}`)
    : (text, { silent }) => sendMessage({ token, chatId, text, silent })
  const remove = dryRun
    ? async (messageId) => console.log(`--- delete post ${messageId} ---`)
    : (messageId) => deleteMessage({ token, chatId, messageId })
  const deps = {
    fetchArchive: (fromYmd, toYmd) => fetchArchive(fromYmd, toYmd),
    fetchImage: (url) => fetchImage(url),
    readRow: readRow62,
    send,
    remove,
    log: (line) => console.log(line),
  }
  const result = await runOnce(parseState(before), deps, new Date())
  const after = JSON.stringify(result.state, null, 2) + '\n'
  if (after !== before) fs.writeFileSync(file, after)
  if (result.problems.length) console.log(`Problems: ${result.problems.join(', ')}${result.exitCode ? '' : ' (already reported)'}`)
  process.exitCode = result.exitCode
}

main().catch((e) => {
  console.error(e.message || e)
  process.exitCode = 1
})
