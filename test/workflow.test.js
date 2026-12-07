// Static checks of the bot workflow: the rules that protect against double posts and repeated e-mails.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'bot.yml'), 'utf8')

test('checkout takes the newest commit of the branch, not the commit of the run event', () => {
  // A re-run or a run that waited in the queue would otherwise read an old state.json and post again.
  assert.match(yml, /uses: actions\/checkout@v5\n\s+with:\n\s+ref: \$\{\{ github\.ref_name \}\}/)
})

test('the state is saved also when the bot step fails', () => {
  assert.match(yml, /- name: Save the state\n\s+if: \$\{\{ !cancelled\(\) \}\}/)
})

test('runs never overlap', () => {
  assert.match(yml, /concurrency:\n\s+group: bot\n\s+cancel-in-progress: false/)
})

test('runs only when started through the API (cron-job.org every 5 minutes) or by hand', () => {
  // GitHub's own schedule was late and unreliable, so the owner chose cron-job.org instead.
  assert.match(yml, /on:\n\s+workflow_dispatch:\npermissions:/)
  assert.doesNotMatch(yml, /schedule:/)
})
