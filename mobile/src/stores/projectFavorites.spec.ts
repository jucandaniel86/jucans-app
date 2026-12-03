// @vitest-environment happy-dom
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '@/services/api'
import { projectsApi } from '@/services/projectsApi'
import { useAuthStore } from '@/stores/auth'
import { useProjectFavoritesStore } from '@/stores/projectFavorites'
import type { Project } from '@/types/projects'

vi.mock('@/services/projectsApi', () => ({
  projectsApi: { favorites: vi.fn(), setFavorite: vi.fn() },
}))

const user = { id: 1, username: 'ana', avatar: null, is_admin: false }
const project: Project = {
  id: 10,
  created_by: 1,
  name: 'Research',
  category_id: 1,
  category: { id: 1, name: 'Health', slug: 'health', sort_order: 0 },
  status: 'active',
  description: null,
  icon: 'folder',
  last_activity_at: '2026-12-01T12:00:00Z',
  default_execution_type: 'one_time',
  progress_type: 'completion',
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish
    reject = fail
  })
  return { promise, resolve, reject }
}
beforeEach(() => {
  setActivePinia(createPinia())
  useAuthStore().user = user
  vi.resetAllMocks()
  vi.mocked(projectsApi.favorites).mockResolvedValue({ data: [] })
})

it('coalesces initialization, suppresses rapid submissions, and replays confirmation over an older GET', async () => {
  const store = useProjectFavoritesStore()
  const read = deferred<{ data: Project[] }>()
  const mutation = deferred<{ data: Project }>()
  vi.mocked(projectsApi.favorites).mockReturnValueOnce(read.promise)
  vi.mocked(projectsApi.setFavorite).mockReturnValueOnce(mutation.promise)
  const loading = Promise.all([store.load(), store.load()])
  await flushPromises()
  expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
  const toggle = store.toggle(project)
  await store.toggle(project)
  expect(store.isFavorite(project)).toBe(true)
  expect(store.isPending(project.id)).toBe(true)
  expect(store.projects.map(({ id }) => id)).toEqual([project.id])
  expect(projectsApi.setFavorite).toHaveBeenCalledExactlyOnceWith(project.id, true)
  mutation.resolve({ data: { ...project, is_favorite: true } })
  await toggle
  read.resolve({ data: [] })
  await loading
  expect(store.isPending(project.id)).toBe(false)
  expect(store.projects).toEqual([{ ...project, is_favorite: true }])
  await store.load()
  expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
})

it('rolls back a failed write and evicts a project after confirmed access loss', async () => {
  const favorite = { ...project, is_favorite: true }
  vi.mocked(projectsApi.favorites).mockResolvedValueOnce({ data: [favorite] })
  const store = useProjectFavoritesStore()
  await store.load()
  const mutation = deferred<{ data: Project }>()
  vi.mocked(projectsApi.setFavorite).mockReturnValueOnce(mutation.promise)
  const toggle = store.toggle(favorite)
  expect(store.projects).toEqual([])
  mutation.reject(new ApiError('Offline', 0))
  await toggle
  expect(store.projects).toEqual([favorite])
  expect(store.isFavorite(favorite)).toBe(true)
  vi.mocked(projectsApi.setFavorite).mockRejectedValueOnce(new ApiError('Revoked', 404))
  await store.toggle(favorite)
  expect(store.projects).toEqual([])
  expect(store.isFavorite(favorite)).toBe(false)
  expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
})

it('keeps confirmed name, icon and archive changes when an older favorite response arrives', async () => {
  const store = useProjectFavoritesStore()
  await store.load()
  const pending = deferred<{ data: Project }>()
  vi.mocked(projectsApi.setFavorite).mockReturnValueOnce(pending.promise)
  const toggle = store.toggle(project)
  const changed = { ...project, name: 'Renamed', icon: 'heart', status: 'archived' as const }
  store.synchronize(changed)
  expect(store.projects).toEqual([])
  pending.resolve({ data: { ...project, is_favorite: true } })
  await toggle
  expect(store.projects).toEqual([])
  store.synchronize({ ...changed, status: 'active', is_favorite: true })
  expect(store.projects.map(({ name, icon }) => [name, icon])).toEqual([['Renamed', 'heart']])
  expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
})

it('clears on same-user session replacement or logout and ignores replaced reads and writes', async () => {
  const auth = useAuthStore()
  const store = useProjectFavoritesStore()
  const read = deferred<{ data: Project[] }>()
  const mutation = deferred<{ data: Project }>()
  vi.mocked(projectsApi.favorites).mockReturnValueOnce(read.promise)
  vi.mocked(projectsApi.setFavorite).mockReturnValueOnce(mutation.promise)
  const oldLoad = store.load()
  const oldWrite = store.toggle(project)
  await flushPromises()
  auth.sessionRevision++
  expect(store.projects).toEqual([])
  expect(store.isPending(project.id)).toBe(false)
  auth.user = { ...user, id: 2 }
  await store.load()
  read.resolve({ data: [project] })
  mutation.resolve({ data: { ...project, is_favorite: true } })
  await Promise.all([oldLoad, oldWrite])
  expect(store.projects).toEqual([])
  expect(projectsApi.favorites).toHaveBeenCalledTimes(2)
  await auth.logout()
  expect(store.status).toBe('idle')
  expect(store.projects).toEqual([])
})
