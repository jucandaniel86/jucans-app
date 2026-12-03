import { defineStore } from 'pinia'
import { computed, shallowReactive, watch } from 'vue'
import { ApiError } from '@/services/api'
import { projectsApi } from '@/services/projectsApi'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { Project } from '@/types/projects'

interface FavoriteChange {
  favorite: boolean
  project: Project
  request?: symbol
}

function updateFavorites(rows: Project[], project: Project, favorite: boolean): Project[] {
  const remaining = rows.filter(({ id }) => id !== project.id)
  return favorite && project.status === 'active'
    ? [...remaining, { ...project, is_favorite: true }]
    : remaining
}

export const useProjectFavoritesStore = defineStore('project-favorites', () => {
  const auth = useAuthStore()
  const notifications = useNotificationStore()
  const catalog = useSessionCatalog<Project[]>(
    () => [],
    async () => (await projectsApi.favorites()).data,
  )
  const changes = shallowReactive(new Map<number, FavoriteChange>())
  const inaccessible = shallowReactive(new Set<number>())

  watch(
    [() => auth.sessionRevision, () => auth.user?.id],
    () => {
      changes.clear()
      inaccessible.clear()
    },
    { flush: 'sync' },
  )

  const projects = computed(() => {
    let rows = catalog.data.value
    for (const { favorite, project, request } of changes.values()) {
      if (request) rows = updateFavorites(rows, project, favorite)
    }
    return [...rows].sort(
      (a, b) =>
        (a.category?.sort_order ?? Infinity) - (b.category?.sort_order ?? Infinity) ||
        a.category_id - b.category_id ||
        b.last_activity_at.localeCompare(a.last_activity_at) ||
        b.id - a.id,
    )
  })

  function isFavorite(project: Project): boolean {
    if (inaccessible.has(project.id)) return false
    const change = changes.get(project.id)
    if (change) return change.favorite
    return project.is_favorite ?? catalog.data.value.some(({ id }) => id === project.id)
  }

  function evict(id: number): void {
    inaccessible.add(id)
    changes.delete(id)
    catalog.update((rows) => rows.filter((row) => row.id !== id))
  }

  function synchronize(project: Project): void {
    inaccessible.delete(project.id)
    const change = changes.get(project.id)
    if (change) changes.set(project.id, { ...change, project })
    catalog.update((rows) => {
      // An optimistic change belongs to the view until its write is confirmed.
      const known = change?.request ? undefined : change?.favorite
      const favorite = known ?? project.is_favorite ?? rows.some(({ id }) => id === project.id)
      return updateFavorites(rows, project, favorite)
    })
  }

  async function toggle(project: Project): Promise<void> {
    const id = project.id
    const previous = changes.get(id)
    if (!auth.user || previous?.request || inaccessible.has(id)) return
    const request = Symbol()
    const favorite = !isFavorite(project)
    changes.set(id, { favorite, request, project })
    try {
      const { data } = await projectsApi.setFavorite(id, favorite)
      const current = changes.get(id)
      if (current?.request !== request) return
      const confirmed = data.is_favorite ?? favorite
      const latest = current.project === project ? data : current.project
      catalog.update((rows) => updateFavorites(rows, latest, confirmed))
      changes.set(id, { favorite: confirmed, project: latest })
    } catch (error) {
      const current = changes.get(id)
      if (current?.request !== request) return
      if (error instanceof ApiError && [403, 404].includes(error.status)) evict(id)
      else if (previous) changes.set(id, { ...previous, project: current.project })
      else changes.delete(id)
      notifications.apiError(error, 'Nu am putut actualiza favoritele.')
    }
  }

  return {
    projects,
    status: catalog.status,
    load: catalog.load,
    retry: catalog.retry,
    isFavorite,
    isPending: (id: number) => Boolean(changes.get(id)?.request),
    synchronize,
    evict,
    toggle,
  }
})
