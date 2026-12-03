import { defineStore } from 'pinia'
import { computed } from 'vue'
import { ApiError } from '@/services/api'
import { projectDailyTasksApi } from '@/services/projectDailyTasksApi'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { DailyTasks } from '@/types/projectDailyTasks'
import { today } from '@/utils/projectTasks'

export const useDailyTasksStore = defineStore('daily-tasks', () => {
  const page = useSessionCatalog<DailyTasks | null>(
    () => null,
    async () => (await projectDailyTasksApi.list(1)).data,
  )
  const todayCount = computed(() => page.data.value?.counts.today ?? 0)
  const invalidate = () => page.invalidate({ preserveData: true, waitForPending: true })

  async function load(refresh = false): Promise<DailyTasks | null> {
    const report = page.data.value
    if (
      refresh ||
      (page.status.value === 'ready' && report && report.date !== today(report.timezone))
    )
      invalidate()
    try {
      await page.retry()
      return page.data.value
    } catch (failure) {
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) page.invalidate()
      throw failure
    }
  }

  function updateTodayCount(count: number): void {
    // Widget mutations update its rows in place. Fetch a fresh page on the next visit.
    invalidate()
    page.update((report) => report && { ...report, counts: { ...report.counts, today: count } })
  }

  async function refresh(): Promise<void> {
    await load(true).catch(() => undefined)
  }

  return { todayCount, load, refresh, updateTodayCount }
})
