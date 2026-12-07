// Prints the ID and title of each channel the bot can see.
// First add the bot to the channel as an admin and post any message there.
// Run it in your own Terminal, so the token does not go into a shared chat:
//   read -s TELEGRAM_BOT_TOKEN; export TELEGRAM_BOT_TOKEN; node bin/channel-id.js
async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) {
    console.error('Set TELEGRAM_BOT_TOKEN')
    process.exitCode = 1
    return
  }
  let json
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(20000) })
    json = await res.json()
  } catch {
    console.error('Telegram: request failed')
    process.exitCode = 1
    return
  }
  if (!json.ok) {
    console.error(`Telegram: ${json.description}`)
    process.exitCode = 1
    return
  }
  const channels = new Map()
  for (const u of json.result) {
    const chat = (u.channel_post || u.edited_channel_post || u.my_chat_member || {}).chat
    if (chat && chat.type === 'channel') channels.set(chat.id, chat.title)
  }
  if (channels.size === 0) console.log('No channel found. Post any message in the channel, then run this again.')
  for (const [id, title] of channels) console.log(`${id}  ${title}`)
}

main()
