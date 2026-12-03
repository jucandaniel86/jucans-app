import { defineStore } from 'pinia'
import { dietsApi } from '@/services/dietsApi'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { DailyStructureConfig } from '@/types/diets'

export const useMealTypesStore = defineStore('meal-types', () =>
  useSessionCatalog<DailyStructureConfig[]>(
    () => [],
    async () => (await dietsApi.getDailyStructureConfig()).data,
  ),
)
