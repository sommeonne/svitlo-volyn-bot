# svitlo-volyn-bot

Posts the planned power outage schedule (ГПВ) of **subqueue 6.2** in Volodymyr (Volyn oblast)
to a private Telegram channel.

Every 5 minutes cron-job.org starts a GitHub Actions job (through the GitHub API) that reads the Volynoblenergo schedule archive
(`api-voe-poweron.inneti.net`). The archive keeps each version of each day's schedule as a PNG
image. The bot reads the 6.2 row from the image and posts when:

1. a day (today or tomorrow) is published for the first time;
2. the 6.2 schedule of today or tomorrow changes. For today, only a change from the current
   half-hour on counts.

A new version that changes only other subqueues gives no post. Posts sent from 23:00 to 07:00
(Kyiv time) arrive without sound.

Post format (Telegram HTML):

```
⚡ Завтра, вт 08.12
Світло буде відсутнє:
┃ 10:00 – 11:30
┃ 18:30 – 22:00
```

A change post shows the new times in bold and the replaced times struck through. It replaces
the day's earlier post: the bot deletes that post, so the channel shows one current post a day.

## Reminders

About 15 minutes before each 6.2 outage of today, the bot posts a reminder with sound:

```
⏰ Через 15 хв відключення
┃ 10:00 – 11:30
```

A run sends it from 15 to 5 minutes before the start, so one failed run does not lose it. No
reminder goes out from 23:00 to 07:00, so an outage at 07:00 gets none. If a schedule change
moves, extends, shortens or removes an outage that has a reminder and has not started, the bot
deletes the reminder. The new time then gets its own reminder. Other reminders stay in the channel.

## When something fails

The channel stays silent. The owner gets the GitHub e-mail for a failed run, once for each
problem:

- the archive or an image does not load for 60 minutes;
- an image cannot be read (for example, a new colour in the table);
- Telegram does not accept a post (the bot tries again on the next run).

The bot keeps its memory in `state.json` and commits it after each change.

## Setup

1. In Telegram, open @BotFather, send `/newbot`, and keep the token. Do not paste the token
   into any chat.
2. Create a private channel, for example «Світло · черга 6.2».
3. Add the bot to the channel as an admin with the right to post messages.
4. Get the channel ID (a number that starts with `-100`). Either:
   - open the channel in https://web.telegram.org/a/ and copy the number after `#` in the
     address bar, or
   - post any message in the channel, then run this in your own Terminal:
     ```
     read -s TELEGRAM_BOT_TOKEN; export TELEGRAM_BOT_TOKEN; node bin/channel-id.js
     ```
5. In this repo on GitHub, open Settings → Secrets and variables → Actions, and add the secrets
   `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHANNEL_ID`.
6. Make sure that GitHub e-mails you about failed Actions runs: your GitHub Settings →
   Notifications → Actions.
7. Start the workflow once by hand (Actions → bot → Run workflow) and check the posts.
8. Invite the other readers.

## Development

```
npm test                                          # all tests (node --test)
DRY_RUN=1 STATE_FILE=/tmp/state.json node bin/bot.js   # live archive, prints the posts
```

Node 24, no packages.

## Notes

- **Test week.** `state.json` → `posts[].delayMin` is the delay of each post after the archive
  version. Run start times: `gh run list -R sommeonne/svitlo-volyn-bot -w bot -L 100`.
- **Trigger.** The workflow has no GitHub schedule: its runs were late. A cron-job.org job
  ("svitlo-volyn-bot trigger", every 5 minutes, Kyiv time) sends
  `POST https://api.github.com/repos/sommeonne/svitlo-volyn-bot/actions/workflows/bot.yml/dispatches`
  with the body `{"ref":"main"}` and the header `Authorization: Bearer <token>`. The token is a
  fine-grained token with "Actions: Read and write" on this repo only. When it expires, the job
  fails and cron-job.org e-mails the owner (after 3 failures in a row): make a new token and put
  it in the job's Authorization header.
- **Keepalive.** Without a GitHub schedule, GitHub's 60-day rule for scheduled workflows does
  not apply; `keepaliveAt` stays as a harmless weekly commit.
