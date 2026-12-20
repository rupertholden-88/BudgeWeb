import test from 'node:test'
import assert from 'node:assert/strict'
import { calcTotals, defaultBudgetData, jointTransfers, householdCostSplit } from '../src/lib/models.ts'
import { readBackup } from '../src/lib/backup.ts'

const income = { mode: 'income' }
const custom = firstPercent => ({mode:'custom', firstPercent})

test('equal is the default and an odd penny is allocated once', () => {
  assert.deepEqual(jointTransfers(10.01, 10, 0), {first:5.01,second:5,firstPct:50,secondPct:50,fallback:false})
})
test('income weights use positive take-home and visibly fall back when both are missing', () => {
  assert.equal(jointTransfers(100, -5, 0, income).fallback,true)
  assert.equal(jointTransfers(100, 4000, 0, income).first,100)
  assert.equal(jointTransfers(100, 0, 4000, income).first,0)
  assert.equal(jointTransfers(100, 1000, 2000, income).second,66.67)
})
test('income and custom transfers conserve the joint total for every percentage', () => {
  for (let pct=0; pct<=100; pct++) {
    for (const rule of [custom(pct),income]) {
      const split = jointTransfers(1234.57,pct,100-pct,rule)
      assert.equal(Math.round(split.first*100)+Math.round(split.second*100),123457)
      assert.equal(split.firstPct,pct)
    }
  }
})
test('joint bills, savings, debt and top-ups change personal balances without moving direct costs', () => {
  const data = defaultBudgetData()
  data.categories = [
    {type:'INCOME',owner:'NIAMH',items:[{amount:3000}]},
    {type:'INCOME',owner:'RUPERT',items:[{amount:1000}]},
    {type:'EXPENSE',owner:'RUPERT',items:[{amount:120,sharedContribution:true}]},
    {type:'EXPENSE',owner:'JOINT',items:[{amount:500}]},
    {type:'SAVINGS',owner:'JOINT',items:[{amount:200}]},
  ]
  data.debts = [{owner:'JOINT',monthlyPayment:250}]
  data.oneOffs = [{owner:'JOINT',month:'2026-05',amount:50,topUp:true},{owner:'JOINT',month:'2026-05',amount:70,fromSavings:true}]
  for(const [jointSplit,n] of [[undefined,500],[income,750],[custom(10),100]]) {
    const budget = {...data,jointSplit}
    const t = calcTotals(budget,{now:new Date(2026,4,7)})
    assert.equal(t.joint.first,n)
    assert.equal(t.netN,3000-n)
    assert.equal(t.netR,n-120)
    assert.equal(t.net,2880)
    assert.equal(householdCostSplit(budget,t).contributionR,1120-n)
  }
})
test('backup accepts old budgets and valid choices and blocks impossible splits', () => {
  for(const jointSplit of [undefined,income,custom(0),custom(100)]) {
    assert.deepEqual(readBackup(JSON.stringify({...defaultBudgetData(),jointSplit})).jointSplit,jointSplit)
  }
  for(const jointSplit of [custom(-1),custom(5.5),custom(101),{mode:'custom'},{mode:'bad'}])
    assert.throws(()=>readBackup(JSON.stringify({...defaultBudgetData(),jointSplit})))
})
