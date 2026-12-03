// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { useRecipeDraft } from '@/composables/useRecipeDraft'
import { useAuthStore } from '@/stores/auth'
import { useFoodTagsStore } from '@/stores/foodTags'
import { useRecipeAuthorsStore } from '@/stores/recipeAuthors'
import { useRecipeFavoritesStore } from '@/stores/recipeFavorites'
import { useRecipeFiltersStore } from '@/stores/recipeFilters'
import RecipesView from '@/views/RecipesView.vue'
import type { RecipeDetail, RecipeFilterConfig } from '@/types/food'

const allPath = '/config/food?recipe_filters=1'
const favoritesPath = allPath + '&favorites_only=1'
const allConfig: RecipeFilterConfig = {
  recipes_count: 8,
  authors: [{ id: 3, name: 'Maria', recipes_count: 4 }],
  tags: [{ id: 4, name: 'Supă', recipes_count: 2 }],
  daily_structures: [{ id: 5, name: 'Prânz', recipes_count: 0 }],
}
const favoritesConfig: RecipeFilterConfig = {
  recipes_count: 2,
  authors: [{ id: 3, name: 'Maria', recipes_count: 0 }],
  tags: [{ id: 4, name: 'Supă', recipes_count: 1 }],
  daily_structures: [{ id: 5, name: 'Prânz', recipes_count: 0 }],
}
const tag = { id: 4, name: 'Supă', normalized_name: 'supa', emoji: null }
const meal = { id: 5, name: 'Prânz', slug: 'pranz' }
const existingRecipe: RecipeDetail = {
  id: 10,
  name: 'Supă',
  description: null,
  image: null,
  image_url: null,
  url: null,
  author: null,
  author_id: 3,
  creator: { id: 1, username: 'admin', avatar: null },
  consumption_days: 1,
  tags: [tag],
  daily_structures: [meal],
  ingredients: [],
  is_favorite: false,
  created_at: null,
  updated_at: null,
}
const user = { id: 1, username: 'admin', avatar: null, is_admin: false }
const fetchMock = vi.fn<typeof fetch>()
const responses = new Map<string, () => Response | Promise<Response>>()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const config = (value: RecipeFilterConfig) => json({ units: {}, recipe_filters: value })
const emptyPage = {
  data: [],
  meta: { total: 0, current_page: 1, last_page: 1, per_page: 20 },
}

let pinia: ReturnType<typeof createPinia>
let scope: ReturnType<typeof effectScope>
const mounted: Array<{ unmount: () => void }> = []

function deferResponse() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

function requests(path: string) {
  return fetchMock.mock.calls.filter(([url, init]) => {
    const request = new URL(String(url))
    return (init?.method ?? 'GET') === 'GET' && request.pathname + request.search === '/api' + path
  }).length
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  scope = effectScope()
  useAuthStore().user = user
  responses.clear()
  responses.set(allPath, () => config(allConfig))
  responses.set(favoritesPath, () => config(favoritesConfig))
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    const request = new URL(String(url))
    const path = request.pathname.replace(/^\/api/, '')
    const method = init?.method ?? 'GET'
    const response = responses.get(method === 'GET' ? path + request.search : method + ' ' + path)
    if (response) return response()
    if (path === '/recipes' && method === 'GET') return json(emptyPage)
    if (path.endsWith('/favorite')) return new Response(null, { status: 204 })
    throw new Error('Unexpected request ' + method + ' ' + path)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  scope.stop()
  vi.unstubAllGlobals()
})

async function renderListing(path: string) {
  const empty = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: empty },
      { path: '/recipes', name: 'recipes', component: RecipesView },
      { path: '/recipes/favorites', name: 'recipe-favorites', component: RecipesView },
    ],
  })
  await router.push(path)
  const wrapper = mount(
    { components: { RouterView }, template: '<RouterView :key="$route.name" />' },
    {
      global: { plugins: [pinia, router] },
      attachTo: document.body,
    },
  )
  mounted.push(wrapper)
  await flushPromises()
  return { router, wrapper }
}

it('reuses each configuration across navigation and changing a filter draft while still fetching listings', async () => {
  const { router, wrapper } = await renderListing('/recipes?tags=4')
  async function checkFilters(total: number, authorCount: number) {
    await wrapper.get('[aria-controls="recipe-filter-dialog"]').trigger('click')
    const dialog = wrapper.get('#recipe-filter-dialog')
    await dialog
      .findAll('button')
      .find((button) => button.text().startsWith('Autor'))!
      .trigger('click')
    const rows = dialog.findAll('.recipe-filter-sheet__row')
    expect(rows.map((row) => row.get('.recipe-filter-sheet__option-count').text())).toEqual([
      String(total),
      String(authorCount),
    ])
    await rows[1]!.trigger('click')
    expect(rows[1]!.attributes('aria-pressed')).toBe('true')
    await dialog.get('[aria-label="Înapoi la filtre"]').trigger('click')
    await dialog.get('[aria-label="Închide"]').trigger('click')
  }
  await checkFilters(8, 4)
  expect(router.currentRoute.value.query).toEqual({ tags: '4' })
  await router.push('/')
  await router.push('/recipes?tags=4')
  await flushPromises()
  await checkFilters(8, 4)
  expect(requests(allPath)).toBe(1)
  expect(requests(favoritesPath)).toBe(0)

  await router.push('/recipes/favorites')
  await flushPromises()
  await checkFilters(2, 0)
  await router.push('/')
  await router.push('/recipes/favorites')
  await flushPromises()
  await checkFilters(2, 0)
  expect(requests(favoritesPath)).toBe(1)
  expect(requests(allPath)).toBe(1)
  const listings = fetchMock.mock.calls.filter(
    ([url]) => new URL(String(url)).pathname === '/api/recipes',
  )
  expect(listings).toHaveLength(4)
})

it('shares one in-flight load per variant and keeps a successfully loaded empty configuration', async () => {
  const store = useRecipeFiltersStore()
  const a = deferResponse()
  const f = deferResponse()
  responses.set(allPath, () => a.promise)
  responses.set(favoritesPath, () => f.promise)
  const loading = Promise.all([
    store.all.load(),
    store.all.load(),
    store.favorites.load(),
    store.favorites.load(),
  ])
  await flushPromises()
  expect(requests(allPath)).toBe(1)
  expect(requests(favoritesPath)).toBe(1)
  const empty = { recipes_count: 0, authors: [], tags: [], daily_structures: [] }
  a.resolve(config(empty))
  f.resolve(config(favoritesConfig))
  await loading
  await Promise.all([store.all.load(), store.favorites.load()])
  expect(store.all.data).toEqual(empty)
  expect(store.favorites.data).toEqual(favoritesConfig)
  expect(requests(allPath)).toBe(1)
  expect(requests(favoritesPath)).toBe(1)
})

it('allows an explicit retry of an optional failed configuration without a retry loop', async () => {
  const store = useRecipeFiltersStore()
  responses.set(allPath, () => json({ message: 'Failed' }, 503))
  await expect(store.all.load()).rejects.toMatchObject({ status: 503 })
  await expect(store.all.load()).rejects.toMatchObject({ status: 503 })
  expect(requests(allPath)).toBe(1)
  expect(store.favorites.status).toBe('idle')
  responses.set(allPath, () => config(allConfig))
  await Promise.all([store.all.retry(), store.all.retry()])
  expect(requests(allPath)).toBe(2)
  expect(store.all.status).toBe('ready')
})

it('synchronizes confirmed author and tag writes with counts intact, including POST of an existing tag', async () => {
  const store = useRecipeFiltersStore()
  const authors = useRecipeAuthorsStore()
  const tags = useFoodTagsStore()
  await Promise.all([store.all.load(), store.favorites.load()])
  responses.set('POST /admin/authors', () => json({ data: { id: 7, name: 'Ana' } }, 201))
  responses.set('POST /admin/authors/3', () => json({ data: { id: 3, name: 'Ada' } }))
  responses.set('POST /food-tags', () =>
    json(
      {
        data: { id: 8, name: 'Ciorbă', normalized_name: 'ciorba', emoji: null },
      },
      201,
    ),
  )
  responses.set('PATCH /food-tags/4', () =>
    json({ data: { ...tag, name: 'Zeamă', normalized_name: 'zeama' } }),
  )
  await authors.save(null, new FormData())
  await authors.save(3, new FormData())
  await tags.create({ name: 'Ciorbă', emoji: null })
  await tags.update(4, { name: 'Zeamă' })
  responses.set('POST /food-tags', () => json({ data: { ...tag, name: 'Zeamă' } }))
  await tags.create({ name: 'Zeamă', emoji: null })

  expect(store.all.data?.authors).toEqual([
    { id: 3, name: 'Ada', recipes_count: 4 },
    { id: 7, name: 'Ana', recipes_count: 0 },
  ])
  expect(store.favorites.data?.authors.map((row) => row.recipes_count)).toEqual([0, 0])
  expect(store.all.data?.tags).toEqual([
    { id: 8, name: 'Ciorbă', recipes_count: 0 },
    { id: 4, name: 'Zeamă', recipes_count: 2 },
  ])
  expect(store.favorites.data?.tags.map((row) => row.recipes_count)).toEqual([0, 1])

  const previous = store.all.data
  responses.set('DELETE /admin/authors/3', () => json({ message: 'Denied' }, 403))
  await expect(authors.remove(3)).rejects.toMatchObject({ status: 403 })
  responses.set('PATCH /food-tags/4', () => json({ message: 'Denied' }, 403))
  await expect(tags.update(4, { name: 'Changed' })).rejects.toMatchObject({ status: 403 })
  expect(store.all.data).toBe(previous)
  responses.set('DELETE /admin/authors/3', () => new Response(null, { status: 204 }))
  await authors.remove(3)
  expect(store.all.data?.authors).toEqual([{ id: 7, name: 'Ana', recipes_count: 0 }])
  expect(store.favorites.data?.authors).toEqual(store.all.data?.authors)
  expect(store.all.data?.recipes_count).toBe(8)
  expect(store.favorites.data?.recipes_count).toBe(2)
  expect(requests(allPath)).toBe(1)
  expect(requests(favoritesPath)).toBe(1)
})

it('looks up missing counts of an existing tag only for variants that are missing the row', async () => {
  const store = useRecipeFiltersStore()
  const tags = useFoodTagsStore()
  responses.set(favoritesPath, () => config({ ...favoritesConfig, tags: [] }))
  await Promise.all([store.all.load(), store.favorites.load()])
  responses.set('POST /food-tags', () => json({ data: tag }))
  await tags.create({ name: tag.name, emoji: null })
  expect(store.all.status).toBe('ready')
  expect(store.favorites.status).toBe('idle')
  expect(requests(favoritesPath)).toBe(1)
  responses.set(favoritesPath, () => config(favoritesConfig))
  await Promise.all([store.all.load(), store.favorites.load()])
  expect(store.favorites.data?.tags).toEqual(favoritesConfig.tags)
  expect(requests(allPath)).toBe(1)
  expect(requests(favoritesPath)).toBe(2)
})

it('replays exact confirmed option changes over an older in-flight GET', async () => {
  const store = useRecipeFiltersStore()
  await store.all.load()
  const olderRead = deferResponse()
  responses.set(allPath, () => olderRead.promise)
  store.all.invalidate()
  const reading = store.all.load()
  await flushPromises()
  responses.set('POST /admin/authors', () => json({ data: { id: 7, name: 'Ana' } }, 201))
  responses.set('POST /admin/authors/3', () => json({ data: { id: 3, name: 'Ada' } }))
  const authors = useRecipeAuthorsStore()
  await authors.save(null, new FormData())
  await authors.save(3, new FormData())
  olderRead.resolve(config(allConfig))
  await reading
  expect(store.all.data?.authors).toEqual([
    { id: 3, name: 'Ada', recipes_count: 4 },
    { id: 7, name: 'Ana', recipes_count: 0 },
  ])
  expect(requests(allPath)).toBe(2)
  expect(requests(favoritesPath)).toBe(0)
})

it('coalesces rapid favorite writes into one active refresh and preserves counts on failed toggles', async () => {
  const { router } = await renderListing('/recipes')
  const stale = deferResponse()
  responses.set(favoritesPath, () => stale.promise)
  await router.push('/recipes/favorites')
  await flushPromises()
  const store = useRecipeFiltersStore()
  const favorites = useRecipeFavoritesStore()
  const all = store.all.data
  await Promise.all([
    favorites.toggle(1, false),
    favorites.toggle(2, true),
    favorites.toggle(3, false),
  ])
  await flushPromises()
  expect(requests(favoritesPath)).toBe(1)
  expect(store.favorites.data).toBeUndefined()
  const current = deferResponse()
  responses.set(favoritesPath, () => current.promise)
  stale.resolve(config(favoritesConfig))
  await flushPromises()
  expect(requests(favoritesPath)).toBe(2)
  expect(store.favorites.data).toBeUndefined()
  current.resolve(config({ ...favoritesConfig, recipes_count: 3 }))
  await flushPromises()
  expect(store.favorites.data?.recipes_count).toBe(3)
  responses.set('DELETE /recipes/1/favorite', () => json({ message: 'Failed' }, 503))
  const failed = favorites.toggle(1, true)
  expect(favorites.changes.get(1)).toEqual({ isFavorite: false, pending: true })
  await failed
  expect(favorites.changes.get(1)).toEqual({ isFavorite: true, pending: false })
  expect(store.favorites.status).toBe('ready')
  expect(store.all.data).toBe(all)
  expect(requests(favoritesPath)).toBe(2)
  expect(requests(allPath)).toBe(1)
})

it('updates exact recipe creation counts and targets only variants affected by confirmed edits', async () => {
  const store = useRecipeFiltersStore()
  await Promise.all([store.all.load(), store.favorites.load()])
  const draft = scope.run(useRecipeDraft)!
  draft.hydrateRecipe(existingRecipe)
  responses.set('POST /recipes', () => json({ data: { ...existingRecipe, id: 11 } }, 201))
  expect(await draft.save()).toBe(true)
  expect(store.all.data?.recipes_count).toBe(9)
  expect(store.all.data?.authors[0]?.recipes_count).toBe(5)
  expect(store.all.data?.tags[0]?.recipes_count).toBe(3)
  expect(store.all.data?.daily_structures[0]?.recipes_count).toBe(1)
  expect(store.favorites.data).toEqual(favoritesConfig)
  await Promise.all([store.all.load(), store.favorites.load()])
  expect(requests(allPath)).toBe(1)
  expect(requests(favoritesPath)).toBe(1)

  const all = store.all.data
  responses.set('POST /recipes/10', () => json({ message: 'Failed' }, 422))
  expect(await draft.save(10)).toBe(false)
  expect(store.all.data).toBe(all)
  expect(store.all.status).toBe('ready')

  const updated = { ...existingRecipe, name: 'Supă de pui' }
  responses.set('POST /recipes/10', () => json({ data: updated }))
  expect(await draft.save(10)).toBe(true)
  expect(store.all.status).toBe('ready')

  const withoutTag = { ...updated, tags: [] }
  draft.recipe.tagIds = []
  responses.set('POST /recipes/10', () => json({ data: withoutTag }))
  expect(await draft.save(10)).toBe(true)
  expect(store.all.status).toBe('idle')
  expect(store.favorites.status).toBe('ready')
  await Promise.all([store.all.load(), store.favorites.load()])
  expect(requests(allPath)).toBe(2)
  expect(requests(favoritesPath)).toBe(1)

  draft.recipe.authorId = ''
  responses.set('POST /recipes/10', () =>
    json({ data: { ...withoutTag, author_id: null, is_favorite: true } }),
  )
  expect(await draft.save(10)).toBe(true)
  expect(store.all.status).toBe('idle')
  expect(store.favorites.status).toBe('idle')
})

it('discards an overlapping filter read after recipe creation and counts the recipe once', async () => {
  const store = useRecipeFiltersStore()
  const olderRead = deferResponse()
  responses.set(allPath, () => olderRead.promise)
  const loading = store.all.load()
  await flushPromises()
  const draft = scope.run(useRecipeDraft)!
  draft.recipe.name = 'Supă'
  responses.set('POST /recipes', () => json({ data: { id: 11, name: 'Supă' } }, 201))
  expect(await draft.save()).toBe(true)
  responses.set(allPath, () => config({ ...allConfig, recipes_count: 9 }))
  const refreshing = store.all.load()
  olderRead.resolve(config({ ...allConfig, recipes_count: 9 }))
  await Promise.all([loading, refreshing])
  expect(store.all.data?.recipes_count).toBe(9)
  expect(requests(allPath)).toBe(2)
  expect(requests(favoritesPath)).toBe(0)
})

it('clears both variants on logout or replacement and ignores reads and queued reloads from the previous session', async () => {
  const auth = useAuthStore()
  const store = useRecipeFiltersStore()
  await Promise.all([store.all.load(), store.favorites.load()])
  const late = deferResponse()
  responses.set(allPath, () => late.promise)
  store.all.invalidate()
  const oldRead = store.all.load()
  await flushPromises()
  store.all.invalidate()
  const queuedRead = store.all.load()
  auth.sessionRevision++ // A session can be replaced even for the same account.
  expect(store.all.data).toBeUndefined()
  expect(store.favorites.data).toBeUndefined()
  const newConfig = { ...allConfig, recipes_count: 10 }
  responses.set(allPath, () => config(newConfig))
  await store.all.load()
  late.resolve(config(allConfig))
  await Promise.all([oldRead, queuedRead])
  expect(store.all.data).toEqual(newConfig)
  expect(requests(allPath)).toBe(3)
  await store.favorites.load()
  auth.user = { ...user, id: 2 }
  expect(store.all.data).toBeUndefined()
  expect(store.favorites.data).toBeUndefined()
  await Promise.all([store.all.load(), store.favorites.load()])
  await auth.logout()
  expect(store.all.status).toBe('idle')
  expect(store.favorites.status).toBe('idle')
  expect(store.all.data).toBeUndefined()
  expect(store.favorites.data).toBeUndefined()
})
