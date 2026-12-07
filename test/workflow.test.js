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

test('runs every 5 minutes, away from the top of the hour, and by hand', () => {
  assert.match(yml, /on:\n\s+schedule:\n\s+- cron: '3-58\/5 \* \* \* \*'\n\s+workflow_dispatch:/)
})
