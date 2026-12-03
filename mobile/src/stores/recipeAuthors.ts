import { defineStore } from 'pinia'
import { authorsApi } from '@/services/authorsApi'
import { useRecipeFiltersStore } from '@/stores/recipeFilters'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { Author } from '@/types/authors'

const order = new Intl.Collator('en', { sensitivity: 'base' })

export const useRecipeAuthorsStore = defineStore('recipe-authors', () => {
  const recipeFilters = useRecipeFiltersStore()
  const { update, mutate, ...catalog } = useSessionCatalog<Author[]>(
    () => [],
    async () => (await authorsApi.list()).data,
  )

  function save(id: number | null, form: FormData): Promise<Author> {
    return mutate(
      async () => (await authorsApi.save(id, form)).data,
      (author) => {
        update((rows) => {
          const ordered = rows.filter((row) => row.id !== author.id)
          const index = ordered.findIndex(
            (row) => (order.compare(author.name, row.name) || author.id - row.id) < 0,
          )
          ordered.splice(index === -1 ? ordered.length : index, 0, author)
          return ordered
        })
        recipeFilters.saveAuthor(author, id === null)
      },
    )
  }

  function remove(id: number): Promise<void> {
    return mutate(
      () => authorsApi.remove(id),
      () => {
        update((rows) => rows.filter((row) => row.id !== id))
        recipeFilters.removeAuthor(id)
      },
    )
  }

  return { ...catalog, save, remove }
})
