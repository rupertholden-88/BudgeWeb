const topics = [
  ['Where do I start?', [
    'In Settings, enter the names you use and your paydays. In Budget, add monthly take-home pay, then bills and savings. Use Wealth → Borrowing for debts. Enter each payment once.',
    'Home shows what remains after the planned costs. Tap the amount to open Budget. Coming up shows the next planned payment for each bill with a payment day in the next 60 days. Open Full 60-day schedule on Home or in Insights to see every date. Check your bank to confirm a payment went through.',
  ]],
  ['How do we split the bills?', [
    'Open Budget → All → Joint contributions. Equal divides joint costs in half. By income follows each person’s share of positive take-home pay. Custom lets you set a whole percentage for the first person.',
    'Check both amounts and tap Save split. The plan updates without moving money. A shared cost paid directly by one person stays with that payer. See Insights → Fair share to compare contributions when both people have income.',
  ]],
  ['How do I mark a bill as essential?', [
    'In Budget, open a spending group and tap a bill. Choose Essential if you would keep paying it without income, or Optional if you could pause it. Both choices keep the bill in your usual spending.',
    'Budge saves your choice automatically. You can also change it in Insights → Your safety net → Review essential costs. Debt repayments always count.',
  ]],
  ['How do I plan for an occasional bill?', [
    'In Budget, open a bill, enter its full price and select the months it is due. Add a payment day to see it on Home. For a cost that happens once, add a one-off in its pay period.',
    'If you choose a savings pot, marking the cost paid reduces the recorded balance by up to the amount available. Undo uses the recorded deduction. For older payments without a deduction record, check the balance manually.',
  ]],
  ['Why do Wealth and my safety net differ?', [
    'Wealth includes investments, pensions and property in net worth and subtracts outstanding debt. In Accounts, check this month’s balances, especially if they carried forward from last month.',
    'In Insights → Your safety net, choose the cash you can use today and the bills you would keep paying. Tap a scenario to see when that cash would run short. The estimates assume you pause new savings.',
  ]],
  ['How do I know my changes are saved?', [
    'Saved on this device means the browser has a copy. If you’re signed in, wait for Synced before editing on another device. To connect a local budget, choose Back up and sign in with Google.',
    'If sync fails, reconnect and tap Retry. If the cloud budget differs, download a backup of your edits first. Use cloud copy replaces the edits on this device. Compare the backup and re-enter any changes you want to keep.',
  ]],
  ['How do I back up or restore a budget?', [
    'In Settings → Export / Import, choose Download backup. The file contains private financial details. Keep it somewhere secure.',
    'Upload a file or paste its contents to preview the changes. Cancel leaves your budget alone. After importing, choose Review previous version to restore the last local copy. The next import or restore replaces that copy. Signing out clears it.',
  ]],
] as const

export default function BudgeGuide() {
  return <details className="card px-4 mb-4">
    <summary className="cursor-pointer py-4 text-lead font-semibold">How Budge works</summary>
    {topics.map(([title, paragraphs]) => <details className="border-t border-line" key={title}>
      <summary className="cursor-pointer min-h-[48px] py-3 text-body font-semibold">{title}</summary>
      {paragraphs.map(text => <p key={text} className="text-label leading-relaxed mt-0 mb-3">{text}</p>)}
    </details>)}
  </details>
}
