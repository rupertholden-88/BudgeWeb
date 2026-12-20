import test from 'node:test'
import assert from 'node:assert/strict'
import { BudgetSync, checkVersion } from '../src/lib/budgetSync.ts'
import { defaultBudgetData, toggleOneOff } from '../src/lib/models.ts'

const date = '2026-01-02'
function payment(balance) {
  const pot = { label: 'Reserve', owner: 'JOINT' }
  return {
    ...defaultBudgetData(),
    oneOffs: [{ id: 'bill', amount: 100, fromSavings: true, savingsFrom: pot }],
    savingsHistory: [{ date, owner: pot.owner, assets: [{ id: 'a', label: pot.label, amount: balance }] }],
  }
}

for (const balance of [0, 50, 150.25]) {
  test('undo restores the original balance of £' + balance, () => {
    const paid = toggleOneOff(payment(balance), 'bill', true, date)
    assert.equal(paid.savingsHistory[0].assets[0].amount, Math.max(balance - 100, 0))
    assert.equal(toggleOneOff(paid, 'bill', true, date), paid)
    const edited = JSON.parse(JSON.stringify(paid))
    edited.oneOffs[0].amount = 500
    edited.oneOffs[0].savingsFrom.label = 'Different'
    edited.savingsHistory[0].assets[0].amount += 5
    const undone = toggleOneOff(edited, 'bill', false, date)
    assert.equal(undone.savingsHistory[0].assets[0].amount, balance + 5)
    assert.equal(toggleOneOff(undone, 'bill', false, date), undone)
  })
}

test('a legacy payment without a debit cannot create savings', () => {
  const old = payment(0)
  old.oneOffs[0].done = true
  assert.equal(toggleOneOff(old, 'bill', false, date).savingsHistory, old.savingsHistory)
})

function device(server, draft = { data: defaultBudgetData(), pending: false, base: null }) {
  const state = { writes: 0, cache: draft }
  const sync = new BudgetSync(draft, {
    watch(receive) {
      state.receive = receive
      receive(server.json)
      return () => {}
    },
    async write(base, next) {
      state.writes++
      await server.wait
      if (server.offline) throw new Error('offline')
      checkVersion(server.json, base, next)
      server.json = next
    },
  }, cache => { state.cache = cache }, (data, status) => Object.assign(state, { data, status }))
  sync.start()
  return { sync, state }
}

test('two devices cannot overwrite each other, even after retry or reload', async () => {
  const server = { json: JSON.stringify(defaultBudgetData()) }
  const a = device(server)
  const b = device(server)
  a.sync.edit({ ...a.state.data, nameJoint: 'A' })
  b.sync.edit({ ...b.state.data, nameJoint: 'B' })
  await a.sync.flush()
  b.state.receive(server.json)
  assert.equal(b.state.data.nameJoint, 'B')
  await b.sync.flush()
  assert.equal(b.state.status, 'conflict')
  b.sync.close()
  const restored = device(server, JSON.parse(JSON.stringify(b.state.cache)))
  await restored.sync.flush()
  assert.equal(restored.state.status, 'conflict')
  assert.equal(JSON.parse(server.json).nameJoint, 'A')
  restored.sync.start(true)
  assert.equal(restored.state.data.nameJoint, 'A')
  assert.equal(restored.state.status, 'synced')
})

test('an edit during an unacknowledged save is queued against the new revision', async () => {
  const { sync, state } = device({ json: null })
  sync.edit({ ...state.data, nameJoint: 'first' })
  const saving = sync.flush()
  sync.edit({ ...state.data, nameJoint: 'second' })
  assert.equal(state.status, 'local')
  await saving
  assert.equal(state.writes, 2)
  assert.equal(state.status, 'synced')
  assert.equal(state.data.nameJoint, 'second')
  sync.close()
})

test('failed sync allows cancelling sign-out, then retrying', async () => {
  const server = { json: null, offline: true }
  const { sync, state } = device(server)
  sync.edit({ ...state.data, nameJoint: 'draft' })
  assert.equal(await sync.prepareSignOut(() => false), false)
  assert.equal(state.status, 'failed')
  assert.equal(state.cache.pending, true)
  server.offline = false
  sync.start()
  await sync.flush()
  assert.equal(state.status, 'synced')
  assert.equal(JSON.parse(server.json).nameJoint, 'draft')
})

test('sign-out flushes once and invalidates delayed callbacks', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const server = { json: null }
  const { sync, state } = device(server)
  sync.edit({ ...state.data, nameJoint: 'last edit' })
  assert.equal(await sync.prepareSignOut(() => assert.fail()), true)
  assert.equal(JSON.parse(server.json).nameJoint, 'last edit')
  state.cache = null
  state.receive(server.json)
  sync.edit(defaultBudgetData())
  t.mock.timers.tick(2000)
  assert.equal(state.cache, null)
  assert.equal(state.writes, 1)
})

test('failed local storage never reports a device save', () => {
  let status
  const sync = new BudgetSync({ data: defaultBudgetData(), base: null, pending: false },
    undefined, () => { throw new Error('quota') }, (_, value) => { status = value })
  sync.edit(payment(50))
  assert.equal(status, 'unsaved')
})

test('closing a session ignores an in-flight acknowledgement', async () => {
  let finish
  const wait = new Promise(resolve => { finish = resolve })
  const { sync, state } = device({ json: null, wait })
  sync.edit(payment(50))
  const saving = sync.flush()
  sync.close()
  state.cache = null
  finish()
  await saving
  assert.equal(state.cache, null)
  assert.equal(state.status, 'local')
})

test('explicit discard cancels retries after failed sign-out sync', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { sync, state } = device({ json: null, offline: true })
  sync.edit(payment(50))
  let prompted = false
  assert.equal(await sync.prepareSignOut(() => { prompted = true; return true }), true)
  assert.ok(prompted)
  sync.start()
  t.mock.timers.tick(2000)
  assert.equal(state.writes, 1)
})

test('an acknowledged write can be retried safely after a lost response', async () => {
  const data = payment(50)
  const server = { json: JSON.stringify(data) }
  const { sync, state } = device(server, { data, pending: true, base: null })
  await sync.flush()
  assert.equal(state.status, 'synced')
  assert.equal(state.cache.pending, false)
})
