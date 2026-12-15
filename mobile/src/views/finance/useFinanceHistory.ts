import { computed, onScopeDispose, ref, shallowReactive, shallowRef, watch, watchEffect } from 'vue'
import { getFinanceHistory, type FinanceHistory } from '@/services/financeApi'
import { useAuthStore } from '@/stores/auth'
import { completedHistoryMonths, offsetFinanceMonth } from './financeHistoryMonths'

export type HistoryEntry =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: FinanceHistory }

const loading = { status: 'loading' } as const

export function useFinanceHistory(options: {
  month: () => string
  active: () => boolean
  revision: () => number | undefined
  referencePeriod?: () => number | undefined
}) {
  const auth = useAuthStore()
  const entries = shallowReactive(new Map<string, HistoryEntry>())
  const pending = new Map<string, AbortController>()
  const requestedMonth = ref<string>()
  const reference = shallowRef<{ month: string; period: number }>()

  function cancel(month: string, request: AbortController) {
    request.abort()
    pending.delete(month)
    entries.delete(month)
  }

  watch([() => auth.user?.id, () => auth.sessionRevision, options.revision], () => {
    for (const [month, request] of pending) cancel(month, request)
    entries.clear()
    if (!options.active()) requestedMonth.value = undefined
    if (!options.referencePeriod?.()) reference.value = undefined
  })

  watchEffect(() => {
    if (options.active()) requestedMonth.value = options.month()
  })
  watch(
    [options.month, () => options.referencePeriod?.()],
    ([month, period]) => {
      if (period) reference.value = { month, period }
    },
    { immediate: true },
  )

  const entry = computed(() => entries.get(requestedMonth.value ?? '') ?? loading)
  // An incomplete selected month can push a completed-month reference outside the API window.
  const extraRange = computed(() => {
    const selected = requestedMonth.value
    if (!selected || reference.value?.month !== selected || entry.value.status !== 'ready') return
    const timeline = completedHistoryMonths(
      entry.value.data.months,
      selected,
      reference.value.period,
    )
    const startOfResponse = offsetFinanceMonth(selected, -11)
    const missing = timeline
      .filter(({ month }) => month < startOfResponse)
      .map(({ month }) => month)
    const end = timeline.at(-1)?.month
    if (missing.length && end) return { missing, end }
  })
  const cachedExtraMonths = computed(() => {
    const months = new Map<string, FinanceHistory['months'][number]>()
    if (!extraRange.value) return months
    for (const cached of entries.values()) {
      if (cached.status !== 'ready') continue
      for (const item of cached.data.months) {
        if (extraRange.value.missing.includes(item.month)) months.set(item.month, item)
      }
    }
    return months
  })
  const additionalMonth = computed(() => {
    if (extraRange.value && cachedExtraMonths.value.size < extraRange.value.missing.length) {
      return extraRange.value.end
    }
  })
  const referenceEntry = computed<HistoryEntry>(() => {
    if (!extraRange.value || entry.value.status !== 'ready') return entry.value
    if (additionalMonth.value) {
      const extra = entries.get(additionalMonth.value) ?? loading
      if (extra.status !== 'ready') return extra
    }
    return {
      status: 'ready',
      data: { months: [...cachedExtraMonths.value.values(), ...entry.value.data.months] },
    }
  })

  async function load(month: string) {
    if (entries.has(month) || !auth.user) return
    const request = new AbortController()
    entries.set(month, loading)
    pending.set(month, request)
    try {
      const data = await getFinanceHistory(month, request.signal)
      if (request.signal.aborted) return
      if (!Array.isArray(data?.months)) throw new Error('Invalid Finance History response')
      entries.set(month, { status: 'ready', data })
    } catch {
      if (!request.signal.aborted) entries.set(month, { status: 'error' })
    } finally {
      if (pending.get(month) === request) pending.delete(month)
    }
  }

  watchEffect(() => {
    const months = auth.user ? [requestedMonth.value, additionalMonth.value] : []
    for (const [month, request] of pending) if (!months.includes(month)) cancel(month, request)
    for (const month of months) if (month) void load(month)
  })

  function retry(includeReference = false) {
    const month = (includeReference && additionalMonth.value) || requestedMonth.value
    if (month && entries.get(month)?.status === 'error') {
      entries.delete(month)
      void load(month)
    }
  }

  onScopeDispose(() => {
    for (const [month, request] of pending) cancel(month, request)
  })

  return { entry, referenceEntry, retry }
}
