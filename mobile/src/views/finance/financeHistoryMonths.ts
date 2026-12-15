import type { FinanceHistory } from '@/services/financeApi'
import { financeMonth } from './financeMonth'

export function offsetFinanceMonth(month: string, offset: number) {
  const date = financeMonth(month)
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

export function completedHistoryMonths(
  months: FinanceHistory['months'],
  selectedMonth: string,
  period: number,
) {
  const completed = months.filter((item) => item.month <= selectedMonth && !item.is_incomplete)
  const byMonth = new Map(completed.map((item) => [item.month, item]))
  const end = completed.reduce((latest, item) => (item.month > latest ? item.month : latest), '')
  if (!end) return []

  return Array.from({ length: period }, (_, index) => {
    const month = offsetFinanceMonth(end, index - period + 1)
    const item = byMonth.get(month)
    return { month, recorded: item?.has_transactions ? item : undefined }
  })
}
