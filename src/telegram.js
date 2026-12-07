// Sends and deletes posts in the Telegram channel through the Bot API.
// Error messages never contain the token (it is part of the request URL).

const TIMEOUT_MS = 20000

// One Bot API call. Returns json.result; throws 'Telegram: <description>' on a failure.
async function call(method, token, payload, fetchFn) {
  let res
  let json = null
  try {
    res = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    json = await res.json().catch(() => null)
  } catch {
    throw new Error('Telegram: request failed')
  }
  if (!json || !json.ok) throw new Error(`Telegram: ${(json && json.description) || `HTTP ${res.status}`}`)
  return json.result
}

// Returns the message ID of the new post.
async function sendMessage({ token, chatId, text, silent }, fetchFn = fetch) {
  const result = await call(
    'sendMessage',
    token,
    { chat_id: chatId, text, parse_mode: 'HTML', disable_notification: silent, link_preview_options: { is_disabled: true } },
    fetchFn,
  )
  return result && result.message_id
}

// A bot can delete its own channel posts for 48 hours after it sent them.
async function deleteMessage({ token, chatId, messageId }, fetchFn = fetch) {
  await call('deleteMessage', token, { chat_id: chatId, message_id: messageId }, fetchFn)
}

module.exports = { sendMessage, deleteMessage }
