import type { FinanceHistory } from '@/services/financeApi'
import { completedHistoryMonths } from './financeHistoryMonths'
import { roundDivision, toCents } from './financeMoney'

export type SimulatorBudget = {
  period: number
  inflows: string | null
  outflows: string | null
  exchangeRate: string
}

export function historicalBudget(months: FinanceHistory['months'], end: string, period: number) {
  const recorded = completedHistoryMonths(months, end, period).flatMap(({ recorded }) =>
    recorded ? [recorded] : [],
  )
  const count = recorded.length
  if (!count) return null

  let inflows = 0n
  let outflows = 0n
  const categories = new Map<number, bigint>()
  for (const { summary, categories: monthlyCategories } of recorded) {
    inflows += toCents(summary.total_inflows)
    outflows += toCents(summary.total_outflow) - toCents(summary.early_loan_repayments)
    for (const category of monthlyCategories) {
      if (category.expense_group === 'living') {
        categories.set(
          category.id,
          (categories.get(category.id) ?? 0n) + toCents(category.amount_ron),
        )
      }
    }
  }

  const divisor = BigInt(count)
  return {
    count,
    inflows: roundDivision(inflows, divisor),
    outflows: roundDivision(outflows, divisor),
    livingCategories: new Map(
      [...categories].map(([id, cents]) => [id, roundDivision(cents, divisor)]),
    ),
  }
}

export function budgetInput(cents: bigint | undefined) {
  if (cents === undefined) return ''
  const magnitude = cents < 0n ? -cents : cents
  const fraction = (magnitude % 100n).toString().padStart(2, '0')
  return `${cents < 0n ? '-' : ''}${magnitude / 100n},${fraction}`
}

export function parseBudgetInput(value: string) {
  const normalized = value.trim().replace(',', '.')
  return /^-?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized) ? toCents(normalized) : null
}
