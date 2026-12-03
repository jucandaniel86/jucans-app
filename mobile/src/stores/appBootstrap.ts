import { defineStore } from 'pinia'
import { watch } from 'vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import { useAuthStore } from '@/stores/auth'
import { useDailyTasksStore } from '@/stores/dailyTasks'
import { useFoodTagsStore } from '@/stores/foodTags'
import { useFoodUnitsStore } from '@/stores/foodUnits'
import { useMealTypesStore } from '@/stores/mealTypes'
import { useProjectCategoriesStore } from '@/stores/projectCategories'
import { useProjectFavoritesStore } from '@/stores/projectFavorites'
import { useRecipeAuthorsStore } from '@/stores/recipeAuthors'
import { useShoppingCategoriesStore } from '@/stores/shoppingCategories'

export const useAppBootstrapStore = defineStore('app-bootstrap', () => {
  const auth = useAuthStore()
  const dailyTasks = useDailyTasksStore()
  const units = useFoodUnitsStore()
  const projectCategories = useProjectCategoriesStore()
  const projectFavorites = useProjectFavoritesStore()
  const shoppingCategories = useShoppingCategoriesStore()
  const authors = useRecipeAuthorsStore()
  const tags = useFoodTagsStore()
  const mealTypes = useMealTypesStore()
  const shopping = useActiveShoppingListStore()
  let startup: Promise<void> | undefined

  watch(
    [() => auth.sessionRevision, () => auth.user?.id],
    () => {
      startup = undefined
    },
    { flush: 'sync' },
  )

  function initialize(): Promise<void> {
    if (!auth.isAuthenticated) return Promise.resolve()
    startup ??= Promise.allSettled([
      units.load(),
      projectCategories.load(),
      projectFavorites.load(),
      shoppingCategories.load(),
      authors.load(),
      tags.load(),
      mealTypes.load(),
      shopping.load(false, { includeUnits: false }),
      dailyTasks.load(),
    ]).then(() => undefined)
    return startup
  }

  return { initialize }
})
