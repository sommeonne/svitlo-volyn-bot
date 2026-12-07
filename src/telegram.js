// Sends one post to the Telegram channel through the Bot API.
// Error messages never contain the token (it is part of the request URL).

const TIMEOUT_MS = 20000

async function sendMessage({ token, chatId, text, silent }, fetchFn = fetch) {
  let res
  let json = null
  try {
    res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_notification: silent,
        link_preview_options: { is_disabled: true },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    json = await res.json().catch(() => null)
  } catch {
    throw new Error('Telegram: request failed')
  }
  if (!json || !json.ok) throw new Error(`Telegram: ${(json && json.description) || `HTTP ${res.status}`}`)
}

module.exports = { sendMessage }
