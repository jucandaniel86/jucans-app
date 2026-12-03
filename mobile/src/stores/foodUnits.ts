import { defineStore } from 'pinia'
import { foodApi } from '@/services/foodApi'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { FoodUnit } from '@/types/food'

export const useFoodUnitsStore = defineStore('food-units', () =>
  useSessionCatalog<Record<string, FoodUnit>>(
    () => ({}),
    async () => (await foodApi.getConfig()).units,
  ),
)
