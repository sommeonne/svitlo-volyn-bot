// The Telegram client, with a fake fetch. Errors must never show the bot token.
const test = require('node:test')
const assert = require('node:assert/strict')
const { sendMessage, deleteMessage } = require('../src/telegram.js')

const answer = (status, body) => async (url, opts) => {
  answer.last = { url, opts }
  return { ok: status === 200, status, json: async () => body }
}

test('sends HTML with the right options', async () => {
  await sendMessage({ token: 'TOKEN', chatId: '-100', text: '<b>x</b>', silent: true }, answer(200, { ok: true }))
  assert.equal(answer.last.url, 'https://api.telegram.org/botTOKEN/sendMessage')
  assert.equal(answer.last.opts.method, 'POST')
  assert.deepEqual(JSON.parse(answer.last.opts.body), {
    chat_id: '-100',
    text: '<b>x</b>',
    parse_mode: 'HTML',
    disable_notification: true,
    link_preview_options: { is_disabled: true },
  })
})

test('an error from Telegram', async () => {
  const err = await sendMessage({ token: 'TOKEN', chatId: '-100', text: 'x', silent: false }, answer(400, { ok: false, description: 'Bad Request: chat not found' })).catch((e) => e)
  assert.match(err.message, /chat not found/)
  assert.ok(!err.message.includes('TOKEN'))
})

test('a network error does not show the token', async () => {
  const failing = async () => {
    throw new TypeError('fetch failed https://api.telegram.org/botTOKEN')
  }
  await assert.rejects(sendMessage({ token: 'TOKEN', chatId: '-100', text: 'x', silent: false }, failing), { message: 'Telegram: request failed' })
})

test('sendMessage returns the message ID', async () => {
  const id = await sendMessage({ token: 'TOKEN', chatId: '-100', text: 'x', silent: false }, answer(200, { ok: true, result: { message_id: 42 } }))
  assert.equal(id, 42)
})

test('deleteMessage deletes one message of the channel', async () => {
  await deleteMessage({ token: 'TOKEN', chatId: '-100', messageId: 42 }, answer(200, { ok: true, result: true }))
  assert.equal(answer.last.url, 'https://api.telegram.org/botTOKEN/deleteMessage')
  assert.deepEqual(JSON.parse(answer.last.opts.body), { chat_id: '-100', message_id: 42 })
  const err = await deleteMessage({ token: 'TOKEN', chatId: '-100', messageId: 42 }, answer(400, { ok: false, description: 'Bad Request: message to delete not found' })).catch((e) => e)
  assert.match(err.message, /message to delete not found/)
  assert.ok(!err.message.includes('TOKEN'))
})
