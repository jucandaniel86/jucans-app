import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { foodApi } from '@/services/foodApi'
import { useRecipeFiltersStore } from '@/stores/recipeFilters'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { FoodTag, FoodTagPayload } from '@/types/food'

interface TagCatalog {
  entries: FoodTag[]
  countsRevision: number
}

const order = new Intl.Collator('en', { sensitivity: 'base' })

export const useFoodTagsStore = defineStore('food-tags', () => {
  const recipeFilters = useRecipeFiltersStore()
  const countsRevision = ref(0)
  const catalog = useSessionCatalog<TagCatalog>(
    () => ({ entries: [], countsRevision: -1 }),
    async () => {
      const revision = countsRevision.value
      const { data: entries } = await foodApi.listTags()
      if (!Array.isArray(entries)) throw new Error('Missing food tag catalog')
      return { entries, countsRevision: revision }
    },
  )
  const data = computed(() => catalog.data.value.entries)
  const countsCurrent = computed(() => catalog.data.value.countsRevision === countsRevision.value)

  function invalidateRecipeCounts(): void {
    countsRevision.value++
  }

  function loadDefinitions(retry = false): Promise<void> {
    if (catalog.data.value.countsRevision >= 0) return Promise.resolve()
    return retry ? catalog.retry() : catalog.load()
  }

  async function loadWithCounts(retry = false): Promise<void> {
    if (catalog.status.value === 'ready' && !countsCurrent.value)
      catalog.invalidate({ preserveData: true })
    await (retry ? catalog.retry() : catalog.load())

    // A catalog request started before a recipe change can still supply definitions.
    if (catalog.status.value === 'ready' && !countsCurrent.value) {
      catalog.invalidate({ preserveData: true })
      await catalog.load()
    }
  }

  async function saveTag(write: () => Promise<{ data: FoodTag; created?: boolean }>): Promise<FoodTag> {
    const result = await catalog.mutate(
      write,
      ({ data: tag, created }) => {
        if (
          tag.recipe_count === undefined &&
          data.value.find((row) => row.id === tag.id)?.recipe_count === undefined
        )
          invalidateRecipeCounts()

        catalog.update((previous) => {
          const existing = previous.entries.find((row) => row.id === tag.id)
          const recipe_count = tag.recipe_count ?? existing?.recipe_count
          const entries = previous.entries.filter((row) => row.id !== tag.id)
          const index = entries.findIndex(
            (row) =>
              (order.compare(tag.normalized_name, row.normalized_name) || tag.id - row.id) < 0,
          )
          entries.splice(index === -1 ? entries.length : index, 0, { ...tag, recipe_count })
          return { ...previous, entries }
        })
        recipeFilters.saveTag(tag, created === true)
      },
    )
    return result.data
  }

  function create(payload: FoodTagPayload): Promise<FoodTag> {
    return saveTag(() => foodApi.createTag(payload))
  }

  function update(id: number, payload: Partial<FoodTagPayload>): Promise<FoodTag> {
    return saveTag(() => foodApi.updateTag(id, payload))
  }

  return {
    data,
    countsCurrent,
    status: catalog.status,
    load: () => loadDefinitions(),
    retry: () => loadDefinitions(true),
    invalidate: () => catalog.invalidate(),
    loadWithCounts,
    invalidateRecipeCounts,
    create,
    update,
  }
})
