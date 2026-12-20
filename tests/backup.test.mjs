import test from 'node:test'
import assert from 'node:assert/strict'
import { readBackup, preserveBudget } from '../src/lib/backup.ts'
import { defaultBudgetData } from '../src/lib/models.ts'

test('backups round trip without dropping balances, names or new fields', () => {
  const data = {...defaultBudgetData(), nameJoint:'House', future:true,
    savingsHistory:[{owner:'JOINT', date:'2024-02-29', assets:[{id:'a',type:'CASH',label:'Reserve',amount:33.5}]}]}
  assert.deepEqual(readBackup(JSON.stringify(data)), data)
})
for (const [name, patch] of Object.entries({
  category: {categories:[{}]}, missing: {debts:undefined},
  debt:{ debts:[{id:'a',monthlyPayment:'500'}] }, property:{properties:[{id:'a',energy:[]}]},
  date:{savingsHistory:[{owner:'JOINT', date:'2025-02-29', assets:[]}]},
  asset:{savingsHistory:[{owner:'JOINT',date:'2024-02-29',assets:[null]}]},
  schedule:{payday:32}, duplicates:{categories:Array(2).fill(defaultBudgetData().categories[0])},
  payslip:{categories:[{...defaultBudgetData().categories[0],items:[{...defaultBudgetData().categories[0].items[0],payslips:[{}]}]}]},
})) test('rejects malformed backup · '+name, () => {
  assert.throws(()=>readBackup(JSON.stringify({...defaultBudgetData(), ...patch})))
})
test('recovery copy must be readable and match before import', () => {
  const data = defaultBudgetData()
  const cache = new Map()
  const storage = {setItem:cache.set.bind(cache), getItem:cache.get.bind(cache)}
  preserveBudget(storage, 'a', data)
  assert.deepEqual(readBackup(cache.get('a')),data)
  assert.throws(()=>preserveBudget({...storage,getItem:()=>null},'a',data))
  assert.throws(()=>preserveBudget({...storage,setItem:()=>{throw new Error('quota')}},'a',data))
})
