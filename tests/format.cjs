const { test } = require('node:test')
const assert = require('node:assert/strict')
const { plural, fmt, fmtBudget, roundPounds, displayedNet, displayedShares } = require('../src/lib/models.ts')

test('plural uses the singular for one and the plural otherwise', () => {
  assert.equal(plural(1, 'item'), '1 item')
  assert.equal(plural(0, 'item'), '0 items')
  assert.equal(plural(2, 'item'), '2 items')
  assert.equal(plural(1, 'policy', 'policies'), '1 policy')
  assert.equal(plural(3, 'policy', 'policies'), '3 policies')
})

test('fmt rounds displayed amounts to the nearest pound', () => {
  assert.equal(roundPounds(1585.39), 1585)
  assert.equal(fmt(1585.39), '£1,585')
  assert.equal(fmt(985.4), '£985')
  assert.equal(fmt(985.5), '£986')
  assert.equal(fmt(-12.4), '-£12')
  assert.equal(fmt(100.00000000001), '£100')
})

test('the same leftover reads the same through the shared formatter', () => {
  const leftover = 1585.39
  assert.equal(fmt(leftover), fmt(leftover))
  assert.equal(fmt(leftover), '£1,585')
  assert.notEqual(fmt(leftover), fmtBudget(leftover))
})

test('displayed interest figures add up', () => {
  const earned = 28.4
  const paid = 23.6
  assert.equal(fmt(earned), '£28')
  assert.equal(fmt(paid), '£24')
  assert.equal(displayedNet(earned, paid), 4)
  assert.equal(fmt(displayedNet(earned, paid)), '£4')
  assert.notEqual(fmt(earned - paid), '£4')
})

test('displayed joint shares add up to the displayed total', () => {
  const shares = displayedShares(2714.6, 1357.3, 1357.3)
  assert.equal(shares.total, 2715)
  assert.equal(shares.first + shares.second, shares.total)
  assert.equal(fmt(shares.total), '£2,715')
})
