import { defineStore } from 'pinia'
import { shallowReactive, watch } from 'vue'
import { getFinanceStatistics, type FinanceStatistics } from '@/services/financeApi'
import { useAuthStore } from './auth'

type Entry =
  { status: 'loading' } | { status: 'ready'; data: FinanceStatistics } | { status: 'error' }

function monthIndex(month: string) {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
}

export const useFinanceStatisticsStore = defineStore('finance-statistics', () => {
  const auth = useAuthStore()
  const entries = shallowReactive(new Map<string, Entry>())

  watch([() => auth.sessionRevision, () => auth.user?.id], () => entries.clear(), { flush: 'sync' })

  async function load(month: string) {
    if (!auth.user || entries.has(month)) return
    const pending = { status: 'loading' } as const
    entries.set(month, pending)
    try {
      const data = await getFinanceStatistics(month)
      if (
        !data?.summary ||
        !Array.isArray(data.categories) ||
        !data.data_quality?.transactions_by_provider ||
        !Array.isArray(data.data_quality.missing_amount_ron)
      ) {
        throw new Error('Invalid Finance statistics response')
      }
      if (entries.get(month) === pending) entries.set(month, { status: 'ready', data })
    } catch {
      if (entries.get(month) === pending) entries.set(month, { status: 'error' })
    }
  }

  function retry(month: string) {
    if (entries.get(month)?.status === 'error') entries.delete(month)
    return load(month)
  }

  function invalidate(...months: string[]) {
    if (months.length === 0) {
      entries.clear()
      return
    }
    const changed = months.map(monthIndex)
    for (const month of entries.keys()) {
      const end = monthIndex(month)
      // Each response includes the selected month and its preceding 11 calendar months.
      if (changed.some((index) => index >= end - 11 && index <= end)) entries.delete(month)
    }
  }

  return { entries, load, retry, invalidate }
})
