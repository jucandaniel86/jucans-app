import { defineStore } from 'pinia'
import { reactive } from 'vue'
import { foodApi } from '@/services/foodApi'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { FoodTag, RecipeFilterConfig, RecipeFilterOption } from '@/types/food'

type RecipeAssignments = {
  author_id: number | null
  tags: number[]
  daily_structures: number[]
}

const order = new Intl.Collator('en', { sensitivity: 'base' })

function insertOption(
  options: RecipeFilterOption[],
  option: RecipeFilterOption,
  nameKey = (name: string) => name,
) {
  const rows = options.filter(({ id }) => id !== option.id)
  const index = rows.findIndex(
    (row) => (order.compare(nameKey(option.name), nameKey(row.name)) || option.id - row.id) < 0,
  )
  rows.splice(index < 0 ? rows.length : index, 0, option)
  return rows
}

function createVariant(favoritesOnly: boolean) {
  const catalog = useSessionCatalog<RecipeFilterConfig | undefined>(
    () => undefined,
    async () => (await foodApi.getConfig({ recipeFilters: true, favoritesOnly })).recipe_filters,
  )
  const invalidate = () => catalog.invalidate({ preserveData: true, waitForPending: true })

  return {
    ...catalog,
    invalidate,
    state: reactive({
      data: catalog.data,
      status: catalog.status,
      load: catalog.load,
      retry: catalog.retry,
      invalidate,
    }),
  }
}

export const useRecipeFiltersStore = defineStore('recipe-filters', () => {
  const all = createVariant(false)
  const favorites = createVariant(true)
  const variants = [all, favorites]

  function saveAuthor(author: Pick<RecipeFilterOption, 'id' | 'name'>, created: boolean): void {
    for (const variant of variants) {
      if (!created && !variant.data.value?.authors.some(({ id }) => id === author.id)) {
        variant.invalidate()
        continue
      }
      variant.update((config) => {
        if (!config) return config
        const previous = config.authors.find(({ id }) => id === author.id)
        if (previous?.name === author.name) return config
        const option = { ...author, recipes_count: previous?.recipes_count ?? 0 }
        return { ...config, authors: insertOption(config.authors, option) }
      })
    }
  }

  function removeAuthor(authorId: number): void {
    for (const variant of variants) {
      variant.update(
        (config) =>
          config && { ...config, authors: config.authors.filter(({ id }) => id !== authorId) },
      )
    }
  }

  function saveTag(tag: FoodTag, created: boolean): void {
    for (const variant of variants) {
      // POST may return an existing tag, and the response can omit its count.
      const count =
        created || tag.recipe_count === 0 ? 0 : variant === all ? tag.recipe_count : undefined
      if (count === undefined && !variant.data.value?.tags.some(({ id }) => id === tag.id)) {
        variant.invalidate()
        continue
      }
      variant.update((config) => {
        if (!config) return config
        const previous = config.tags.find(({ id }) => id === tag.id)
        const recipes_count = previous?.recipes_count ?? count
        if (recipes_count === undefined || previous?.name === tag.name) return config
        const option = { id: tag.id, name: tag.name, recipes_count }
        return {
          ...config,
          tags: insertOption(config.tags, option, (name) => name.trim().replace(/\s+/g, ' ')),
        }
      })
    }
  }

  function prepareRecipeCreation(): (assignments: RecipeAssignments) => void {
    const snapshot = all.status.value === 'ready' ? all.data.value : undefined
    return ({ author_id, tags, daily_structures }) => {
      // A read overlapping the write may already include the recipe.
      if (!snapshot || all.status.value !== 'ready' || snapshot !== all.data.value) {
        all.invalidate()
        return
      }
      const authors = author_id === null ? [] : [author_id]
      const groups = [
        [snapshot.authors, authors],
        [snapshot.tags, tags],
        [snapshot.daily_structures, daily_structures],
      ] as const
      if (
        groups.some(([options, ids]) => ids.some((id) => !options.some((row) => row.id === id)))
      ) {
        all.invalidate()
        return
      }
      const increment = (options: RecipeFilterOption[], ids: number[]) =>
        options.map((option) =>
          ids.includes(option.id) ? { ...option, recipes_count: option.recipes_count + 1 } : option,
        )
      all.update(() => ({
        recipes_count: snapshot.recipes_count + 1,
        authors: increment(snapshot.authors, authors),
        tags: increment(snapshot.tags, tags),
        daily_structures: increment(snapshot.daily_structures, daily_structures),
      }))
    }
  }

  function recipeAssignmentsChanged(isFavorite?: boolean): void {
    all.invalidate()
    if (isFavorite !== false) favorites.invalidate()
  }

  return {
    all: all.state,
    favorites: favorites.state,
    saveAuthor,
    removeAuthor,
    saveTag,
    prepareRecipeCreation,
    recipeAssignmentsChanged,
  }
})
