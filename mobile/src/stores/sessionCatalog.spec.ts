// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppLayout from '@/layouts/AppLayout.vue'
import ShoppingCategorySelect from '@/components/shopping/ShoppingCategorySelect.vue'
import ProjectsView from '@/views/projects/ProjectsView.vue'
import ProjectFormView from '@/views/projects/ProjectFormView.vue'
import RecipeDetailView from '@/views/RecipeDetailView.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import { useAppBootstrapStore } from '@/stores/appBootstrap'
import { useAuthStore } from '@/stores/auth'
import { useFoodUnitsStore } from '@/stores/foodUnits'
import { useProjectCategoriesStore } from '@/stores/projectCategories'
import { useShoppingCategoriesStore } from '@/stores/shoppingCategories'

const projectCategory = { id: 4, name: 'Sănătate', slug: 'sanatate', sort_order: 4 }
const shoppingCategory = { id: 5, name: 'Legume', emoji: '🥕', sort_order: 1 }
const units = { gram: { name: 'Grame', label: 'g', aliases: [] } }
const catalogs = [
  {
    path: '/config/food',
    useStore: useFoodUnitsStore,
    payload: { units },
    empty: { units: {} },
    data: units,
  },
  {
    path: '/project-categories',
    useStore: useProjectCategoriesStore,
    payload: { data: [projectCategory] },
    empty: { data: [] },
    data: [projectCategory],
  },
  {
    path: '/shopping-categories',
    useStore: useShoppingCategoriesStore,
    payload: { data: [shoppingCategory] },
    empty: { data: [] },
    data: [shoppingCategory],
  },
]

const fetchMock = vi.fn<typeof fetch>()
let pinia: ReturnType<typeof createPinia>
let catalogResponse: (path: string) => Promise<Response> | Response
let withActiveList: boolean
const wrappers: ReturnType<typeof mount>[] = []

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((finish) => {
    resolve = finish
  })
  return { promise, resolve }
}

function requestPaths(): string[] {
  return fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname.replace(/^\/api/, ''))
}

function count(path: string): number {
  return requestPaths().filter((request) => request === path).length
}

beforeEach(async () => {
  pinia = createPinia()
  setActivePinia(pinia)
  localStorage.clear()
  vi.stubGlobal('fetch', fetchMock)
  withActiveList = false
  catalogResponse = (path) => json(catalogs.find((catalog) => catalog.path === path)?.payload)
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname.replace(/^\/api/, '')
    if (path === '/auth/login') {
      const { username } = JSON.parse(String(init?.body))
      return json({
        token: username,
        user: { id: username === 'daniel' ? 1 : 2, username, avatar: null, is_admin: false },
      })
    }
    if (path === '/auth/logout') return new Response(null, { status: 204 })
    if (path === '/shopping-lists/open')
      return json({ data: withActiveList ? [{ id: 8, status: 'open', is_creator: true }] : [] })
    if (path === '/shopping-lists/8')
      return json({ data: { id: 8, status: 'open', items: [{ id: 1, is_checked: false }] } })
    if (path === '/projects') return json({ data: [], meta: { current_page: 1, last_page: 1 } })
    if (path === '/projects/daily-tasks')
      return json({ data: { counts: { today: 0 } } })
    if (path === '/recipes/12/open' && init?.method === 'POST')
      return json({
        data: {
          id: 12,
          name: 'Supă',
          tags: [],
          ingredients: [{ id: 1, name: 'Morcovi', value: '200', unit: 'gram' }],
        },
      })
    if (catalogs.some((catalog) => catalog.path === path)) return catalogResponse(path)
    if (['/authors', '/food-tags', '/diets/daily-structures', '/projects/favorites'].includes(path))
      return json({ data: [] })
    throw new Error(`Unexpected request: ${path}`)
  })
  await useAuthStore().login({ username: 'daniel', pin: '1234' })
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe.each(catalogs)('$path catalog', ({ path, useStore, payload, empty, data }) => {
  it('coalesces concurrent loads and serves later consumers from memory', async () => {
    const response = deferred()
    catalogResponse = () => response.promise
    const catalog = useStore()
    const first = catalog.load()
    const second = useStore().load()
    await flushPromises()
    expect(count(path)).toBe(1)
    expect(catalog.status).toBe('loading')

    response.resolve(json(payload))
    await Promise.all([first, second, catalog.load()])
    expect(catalog.status).toBe('ready')
    expect(useStore().data).toEqual(data)
    await useStore().load()
    expect(count(path)).toBe(1)
  })

  it('treats an empty catalog as initialized until explicitly invalidated', async () => {
    catalogResponse = () => json(empty)
    const catalog = useStore()
    await catalog.load()
    await catalog.load()
    expect(catalog.status).toBe('ready')
    expect(count(path)).toBe(1)
    catalog.invalidate()
    expect(catalog.status).toBe('idle')
    await catalog.load()
    expect(count(path)).toBe(2)
  })

  it('retries only on demand and joins concurrent retries', async () => {
    catalogResponse = () => json({ message: 'Temporarily unavailable' }, 503)
    const catalog = useStore()
    await expect(catalog.load()).rejects.toMatchObject({ status: 503 })
    await expect(catalog.load()).rejects.toMatchObject({ status: 503 })
    expect(catalog.status).toBe('error')
    expect(count(path)).toBe(1)

    catalogResponse = () => json(payload)
    await Promise.all([catalog.retry(), catalog.retry()])
    expect(count(path)).toBe(2)
    expect(catalog.data).toEqual(data)
  })
})

it('clears all loaded catalogs on logout and on account replacement', async () => {
  const auth = useAuthStore()
  const stores = catalogs.map(({ useStore }) => useStore())
  await Promise.all(stores.map((store) => store.load()))
  await auth.logout()
  expect(stores.map(({ status }) => status)).toEqual(['idle', 'idle', 'idle'])
  expect(stores.map(({ data }) => data)).toEqual([{}, [], []])
  await Promise.all(stores.map((store) => store.load()))
  expect(catalogs.map(({ path }) => count(path))).toEqual([1, 1, 1])

  await auth.login({ username: 'alina', pin: '1234' })
  await Promise.all(stores.map((store) => store.load()))
  expect(catalogs.map(({ path }) => count(path))).toEqual([2, 2, 2])
  await auth.login({ username: 'daniel', pin: '1234' })
  expect(stores.map(({ status }) => status)).toEqual(['idle', 'idle', 'idle'])
  expect(stores.map(({ data }) => data)).toEqual([{}, [], []])
})

it('ignores a late success after logout and another login with the same account and token', async () => {
  const oldResponse = deferred()
  const newResponse = deferred()
  catalogResponse = () => oldResponse.promise
  const auth = useAuthStore()
  const catalog = useFoodUnitsStore()
  const oldLoad = catalog.load()
  await flushPromises()
  await auth.logout()
  await auth.login({ username: 'daniel', pin: '1234' })

  catalogResponse = () => newResponse.promise
  const newLoad = catalog.load()
  await flushPromises()
  oldResponse.resolve(json({ units: { obsolete: { name: 'Obsolete', label: '' } } }))
  await oldLoad
  expect(catalog.status).toBe('loading')
  expect(catalog.data).toEqual({})
  const join = catalog.load()
  newResponse.resolve(json({ units }))
  await Promise.all([newLoad, join])
  expect(count('/config/food')).toBe(2)
  expect(catalog.data).toEqual(units)
})

it('clears catalogs on a successful replacement login even when the user and token are unchanged', async () => {
  const auth = useAuthStore()
  const catalog = useProjectCategoriesStore()
  await catalog.load()
  await auth.login({ username: 'daniel', pin: '1234' })
  expect(catalog.data).toEqual([])
  expect(catalog.status).toBe('idle')
  await catalog.load()
  expect(count('/project-categories')).toBe(2)
})

it('preloads global catalogs on a cold Projects visit and reuses them when reopening the form', async () => {
  withActiveList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: AppLayout,
        children: [
          {
            path: 'projects',
            name: 'projects',
            component: ProjectsView,
            meta: { shoppingList: 'hidden' },
          },
          {
            path: 'projects/create',
            name: 'project-create',
            component: ProjectFormView,
            meta: { shoppingList: 'hidden' },
          },
        ],
      },
    ],
  })
  await router.push('/projects')
  useAuthStore(pinia).isRestoring = false
  void useAppBootstrapStore(pinia).initialize()
  const wrapper = mount(RouterView, {
    global: { plugins: [pinia, router], stubs: { AppHeader: true, AppDrawer: true } },
  })
  wrappers.push(wrapper)
  await flushPromises()
  expect(
    requestPaths()
      .filter((path) => path !== '/auth/login')
      .sort(),
  ).toEqual([
    '/authors',
    '/config/food',
    '/diets/daily-structures',
    '/food-tags',
    '/project-categories',
    '/projects',
    '/projects/daily-tasks',
    '/projects/favorites',
    '/shopping-categories',
    '/shopping-lists/8',
    '/shopping-lists/open',
  ])

  for (let opening = 0; opening < 2; opening++) {
    await router.push('/projects/create')
    await flushPromises()
    expect(wrapper.text()).toContain(projectCategory.name)
    await router.push('/projects')
    await flushPromises()
  }
  expect(count('/project-categories')).toBe(1)
  expect(count('/config/food')).toBe(1)
  expect(count('/shopping-lists/open')).toBe(1)
})

it('shares the authenticated category endpoint across mounted shopping selectors', async () => {
  const options = { props: { modelValue: shoppingCategory.id }, global: { plugins: [pinia] } }
  const first = mount(ShoppingCategorySelect, options)
  const second = mount(ShoppingCategorySelect, options)
  wrappers.push(first, second)
  await flushPromises()
  expect(first.get('select').element.value).toBe(String(shoppingCategory.id))
  expect(second.get('select').text()).toContain(shoppingCategory.name)
  expect(count('/shopping-categories')).toBe(1)
  expect(count('/admin/shopping-categories')).toBe(0)
})

it('shares units across the active shopping store and recipe detail, including a warm revisit', async () => {
  withActiveList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  const response = deferred()
  catalogResponse = () => response.promise
  const shopping = useActiveShoppingListStore()
  const loadShopping = shopping.load()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/recipes', name: 'recipes', component: { template: '<p>Recipes</p>' } },
      { path: '/recipes/:id', name: 'recipe-detail', component: RecipeDetailView },
      { path: '/shopping-list', name: 'shopping-list', component: { template: '<p>Shopping</p>' } },
    ],
  })
  await router.push('/recipes/12')
  const wrapper = mount(RouterView, { global: { plugins: [pinia, router] } })
  wrappers.push(wrapper)
  await flushPromises()
  expect(count('/config/food')).toBe(1)
  response.resolve(json({ units }))
  await loadShopping
  await flushPromises()
  expect(shopping.units).toEqual(units)
  expect(wrapper.text()).toContain('200 g Morcovi')

  await router.push('/recipes')
  await router.push('/recipes/12')
  await flushPromises()
  expect(count('/config/food')).toBe(1)
  expect(count('/recipes/12/open')).toBe(2)
})
