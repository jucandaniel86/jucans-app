import { defineStore } from 'pinia'
import { shallowReactive, shallowRef, watch } from 'vue'

import { foodApi } from '@/services/foodApi'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'
import { useRecipeFiltersStore } from '@/stores/recipeFilters'

interface FavoriteChange {
  isFavorite: boolean
  pending: boolean
}

export const useRecipeFavoritesStore = defineStore('recipeFavorites', () => {
  const auth = useAuthStore()
  const notifications = useNotificationStore()
  const recipeFilters = useRecipeFiltersStore()
  const changes = shallowReactive(new Map<number, FavoriteChange>())
  const lastMutation = shallowRef<{ recipeId: number; isFavorite: boolean }>()

  watch(
    [() => auth.sessionRevision, () => auth.user?.id],
    () => {
      changes.clear()
      lastMutation.value = undefined
    },
    { flush: 'sync' },
  )

  async function toggle(recipeId: number, serverFavorite: boolean): Promise<void> {
    const previous = changes.get(recipeId)
    if (!auth.user || previous?.pending) return

    const change = { isFavorite: !(previous?.isFavorite ?? serverFavorite), pending: true }
    changes.set(recipeId, change)

    try {
      await foodApi.setRecipeFavorite(recipeId, change.isFavorite)
      if (changes.get(recipeId) !== change) return
      changes.set(recipeId, { ...change, pending: false })
      recipeFilters.favorites.invalidate()
      lastMutation.value = { recipeId, isFavorite: change.isFavorite }
    } catch (error) {
      if (changes.get(recipeId) !== change) return
      if (previous) changes.set(recipeId, previous)
      else changes.delete(recipeId)
      notifications.apiError(error, 'Nu am putut actualiza favoritele.')
    }
  }

  return { changes, lastMutation, toggle }
})
