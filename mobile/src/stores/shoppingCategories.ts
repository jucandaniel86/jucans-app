import { defineStore } from 'pinia'
import { shoppingApi } from '@/services/shoppingApi'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { ShoppingCategory } from '@/types/food'

export const useShoppingCategoriesStore = defineStore('shopping-categories', () =>
  useSessionCatalog<ShoppingCategory[]>(
    () => [],
    async () => (await shoppingApi.categories()).data,
  ),
)
