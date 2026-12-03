// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '@/App.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import HomeView from '@/views/HomeView.vue'
import LoginView from '@/views/LoginView.vue'
import ProjectsView from '@/views/projects/ProjectsView.vue'
import ProjectFormView from '@/views/projects/ProjectFormView.vue'
import ShoppingListView from '@/views/ShoppingListView.vue'
import ShoppingListsView from '@/views/ShoppingListsView.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import { useAppBootstrapStore } from '@/stores/appBootstrap'
import { useDailyTasksStore } from '@/stores/dailyTasks'
import { useFoodUnitsStore } from '@/stores/foodUnits'
import { useRecipeAuthorsStore } from '@/stores/recipeAuthors'
import { useAuthStore } from '@/stores/auth'
import { today } from '@/utils/projectTasks'

const account = { id: 1, username: 'ana', avatar: null, is_admin: false }
const units = { gram: { name: 'Grame', label: 'g', aliases: [] } }
const category = { id: 2, name: 'Casa', slug: 'casa', sort_order: 0 }
const catalogs = {
  '/config/food': { units },
  '/project-categories': { data: [category] },
  '/shopping-categories': { data: [] },
  '/authors': { data: [] },
  '/food-tags': { data: [] },
  '/diets/daily-structures': { data: [] },
  '/projects/favorites': { data: [] },
}
const dailyTasksPath = '/projects/daily-tasks?section=active&page=1&per_page=20'
const globalGets = [...Object.keys(catalogs), dailyTasksPath].map((path) => 'GET ' + path)
const tasksReport = (todayCount = 0) => ({
  data: {
    date: today('UTC'),
    timezone: 'UTC',
    counts: { overdue: 6, today: todayCount, persistent: 2, completed: 3 },
    summary: { scheduled: todayCount + 3, completed: 3 },
    projects: [],
    rows: [],
    pagination: { page: 1, last_page: 1 },
  },
})
const shoppingSummary = {
  id: 8,
  name: 'Current list',
  status: 'open',
  is_creator: true,
  visibility: 'private',
  items_count: 1,
  unchecked_items_count: 1,
  recipes_count: 0,
}
const shoppingDetail = {
  ...shoppingSummary,
  items: [{ id: 9, name: 'Sare', is_checked: false, quantity: null }],
}
const fetchMock = vi.fn<typeof fetch>()
const overrides = new Map<string, () => Response | Promise<Response>>()
const wrappers: Array<{ unmount: () => void }> = []
let pinia: ReturnType<typeof createPinia>
let hasShoppingList: boolean

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const emptyPage = { data: [], meta: { current_page: 1, last_page: 1, total: 0, per_page: 20 } }

function requests() {
  return fetchMock.mock.calls.map(([url, init]) => {
    const request = new URL(String(url))
    return {
      method: init?.method ?? 'GET',
      path: request.pathname.replace(/^\/api/, ''),
      query: request.search,
      auth: new Headers(init?.headers).get('Authorization'),
    }
  })
}

function paths() {
  return requests()
    .map(({ method, path, query }) => method + ' ' + path + query)
    .sort()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'debug').mockImplementation(() => {})
  localStorage.clear()
  pinia = createPinia()
  hasShoppingList = false
  overrides.clear()
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    const request = new URL(String(url))
    const path = request.pathname.replace(/^\/api/, '')
    const handler = overrides.get(path + request.search)
    if (handler) return handler()
    if (path === '/auth/me') return json({ data: account })
    if (path === '/auth/login') {
      const { username } = JSON.parse(String(init?.body))
      return json({
        token: username + '-token',
        user: username === account.username ? account : { ...account, id: 2, username },
      })
    }
    if (path === '/auth/logout') return new Response(null, { status: 204 })
    if (path === '/shopping-lists/open')
      return json({ data: hasShoppingList ? [shoppingSummary] : [] })
    if (path === '/shopping-lists/8') return json({ data: shoppingDetail })
    if (path === '/shopping-lists' && request.search === '?page=1&status=closed')
      return json(emptyPage)
    if (path === '/projects' || path === '/recipes') return json(emptyPage)
    if (path === '/projects/daily-tasks') return json(tasksReport())
    if (!request.search && Object.hasOwn(catalogs, path))
      return json(catalogs[path as keyof typeof catalogs])
    throw new Error('Unexpected request ' + path + request.search)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function start(path: string, restore = true) {
  if (restore) localStorage.setItem('jucans.auth-token', 'ana-token')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: LoginView, meta: { guestOnly: true } },
      {
        path: '/',
        component: AppLayout,
        meta: { requiresAuth: true },
        children: [
          { path: '', name: 'home', component: HomeView },
          {
            path: 'projects',
            name: 'projects',
            component: ProjectsView,
          },
          { path: 'projects/create', name: 'project-create', component: ProjectFormView },
          {
            path: 'shopping-list',
            name: 'shopping-list',
            component: ShoppingListView,
          },
          { path: 'shopping-lists', name: 'shopping-lists', component: ShoppingListsView },
          {
            path: 'shopping-lists/history',
            name: 'shopping-history',
            component: ShoppingListsView,
            props: { showHistory: true },
          },
          { path: 'shopping-lists/:id', name: 'shopping-list-detail', component: ShoppingListView },
        ],
      },
    ],
  })
  await router.push(path)
  const wrapper = mount(App, {
    global: {
      plugins: [pinia, router],
      stubs: { AppNotifications: true, AppConfirmation: true, AppDrawer: true },
    },
  })
  wrappers.push(wrapper)
  return { router, wrapper }
}

async function reveal() {
  await vi.advanceTimersByTimeAsync(750)
  await flushPromises()
}

async function login(wrapper: Awaited<ReturnType<typeof start>>['wrapper']) {
  await wrapper.get('input[autocomplete="username"]').setValue(account.username)
  await wrapper.get('input[type="password"]').setValue('1234')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

it('measures a restored Projects deep link and a selected shopping list', async () => {
  hasShoppingList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  const { router, wrapper } = await start('/projects')
  await reveal()
  expect(useAuthStore(pinia).isAuthenticated).toBe(true)
  expect(router.currentRoute.value.name).toBe('projects')
  expect(wrapper.get('h1').text()).toBe('Projects')
  expect(paths()).toEqual(
    [
      'GET /auth/me',
      ...globalGets,
      'GET /projects?status=active&page=1&per_page=30',
      'GET /shopping-lists/8',
      'GET /shopping-lists/open',
    ].sort(),
  )
})

it('measures first Home load after interactive login with no selected shopping list', async () => {
  const { router, wrapper } = await start('/login', false)
  await reveal()
  expect(paths()).toEqual([])
  await login(wrapper)
  expect(router.currentRoute.value.name).toBe('home')
  expect(wrapper.text()).toContain('Bună, Ana')
  expect(paths()).toEqual(
    [
      'POST /auth/login',
      ...globalGets,
      'GET /recipes?page=1&per_page=1',
      'GET /shopping-lists/open',
    ].sort(),
  )
})

it('measures the cold current shopping list route with a selected list', async () => {
  hasShoppingList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  const { router, wrapper } = await start('/shopping-list')
  await reveal()
  expect(router.currentRoute.value.name).toBe('shopping-list')
  expect(wrapper.text()).toContain('Sare')
  expect(paths()).toEqual(
    ['GET /auth/me', ...globalGets, 'GET /shopping-lists/8', 'GET /shopping-lists/open'].sort(),
  )
})

it('opens the current list from the header and reuses its state in management', async () => {
  hasShoppingList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  const { router, wrapper } = await start('/projects')
  await reveal()
  await wrapper.get('.app-header__shopping').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('shopping-list')
  expect(wrapper.text()).toContain('Sare')
  expect(wrapper.find('dialog[open]').exists()).toBe(false)

  await router.push({ name: 'shopping-lists' })
  await flushPromises()
  expect(wrapper.get('h1').text()).toBe('Liste de cumpărături')
  expect(wrapper.get('.shopping-lists__row').text()).toContain('✓ Curentă')
  await wrapper.get('.shopping-lists__link').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('shopping-list-detail')
  expect(wrapper.text()).toContain('Sare')
  expect(count('/shopping-lists/open')).toBe(1)
  expect(count('/shopping-lists/8')).toBe(1)
})

it('shows only today’s pending count and takes the header shortcut to the shared Home widget', async () => {
  overrides.set(dailyTasksPath, () => json(tasksReport(4)))
  const { router, wrapper } = await start('/projects')
  await reveal()
  expect(wrapper.get('.app-header__daily-tasks-count').text()).toBe('4')
  await wrapper.get('.app-header__daily-tasks').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.fullPath).toBe('/#daily-tasks')
  expect(wrapper.get('#daily-tasks h2').text()).toBe('Taskurile zilei')
  expect(count('/projects/daily-tasks')).toBe(1)

  await router.push({ name: 'projects' })
  overrides.set(dailyTasksPath, () => json(tasksReport()))
  await useDailyTasksStore(pinia).refresh()
  await flushPromises()
  expect(wrapper.find('.app-header__daily-tasks-count').exists()).toBe(false)
  expect(wrapper.find('.app-header__daily-tasks').exists()).toBe(true)
})

function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const count = (path: string) =>
  requests().filter((call) => call.path === path && call.method === 'GET').length

it('joins pending page loads, preserves splash timing, and stays idempotent across navigation', async () => {
  const categoryRead = deferred()
  const unrelatedRead = deferred()
  const open = deferred()
  overrides.set('/project-categories', () => categoryRead.promise)
  overrides.set('/config/food', () => unrelatedRead.promise)
  overrides.set('/shopping-lists/open', () => open.promise)
  hasShoppingList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  const { router, wrapper } = await start('/projects/create')

  await vi.advanceTimersByTimeAsync(749)
  expect(wrapper.find('.loading-screen').exists()).toBe(true)
  expect(paths()).toEqual(['GET /auth/me'])
  await vi.advanceTimersByTimeAsync(1)
  await flushPromises()

  expect(wrapper.find('.loading-screen').exists()).toBe(false)
  expect(router.currentRoute.value.name).toBe('project-create')
  expect(count('/project-categories')).toBe(1)
  expect(count('/config/food')).toBe(1)
  expect(count('/shopping-lists/8')).toBe(0)
  const bootstrap = useAppBootstrapStore(pinia)
  const repeated = Promise.all([bootstrap.initialize(), bootstrap.initialize()])

  categoryRead.resolve(json({ data: [category] }))
  open.resolve(json({ data: [shoppingSummary] }))
  await flushPromises()
  expect(wrapper.text()).toContain(category.name)
  expect(count('/shopping-lists/8')).toBe(1)
  // Units can stay pending while the form and the selected shopping list are usable.
  expect(useActiveShoppingListStore(pinia).list?.id).toBe(shoppingSummary.id)
  expect(useFoodUnitsStore(pinia).status).toBe('loading')
  await router.push('/projects')
  await flushPromises()
  await router.push('/projects/create')
  await flushPromises()
  expect(wrapper.text()).toContain(category.name)
  unrelatedRead.resolve(json({ units }))
  await repeated
  await bootstrap.initialize()
  expect(paths()).toEqual(
    [
      'GET /auth/me',
      ...globalGets,
      'GET /projects?status=active&page=1&per_page=30',
      'GET /shopping-lists/open',
      'GET /shopping-lists/8',
    ].sort(),
  )
})

it('isolates a rate-limited catalog and recovers it with a controlled retry', async () => {
  overrides.set('/authors', () => json({ message: 'Too Many Attempts.' }, 429))
  const { wrapper } = await start('/projects')
  await reveal()
  const authors = useRecipeAuthorsStore(pinia)
  const bootstrap = useAppBootstrapStore(pinia)
  await bootstrap.initialize()
  expect(wrapper.get('h1').text()).toBe('Projects')
  expect(useAuthStore(pinia).isAuthenticated).toBe(true)
  expect(authors.status).toBe('error')
  expect(useFoodUnitsStore(pinia).data).toEqual(units)
  expect(useActiveShoppingListStore(pinia).loaded).toBe(true)
  await expect(authors.load()).rejects.toMatchObject({ status: 429 })
  expect(count('/authors')).toBe(1)

  overrides.delete('/authors')
  await Promise.all([authors.retry(), authors.retry()])
  await bootstrap.initialize()
  expect(authors.status).toBe('ready')
  expect(count('/authors')).toBe(2)
  for (const path of Object.keys(catalogs).filter((path) => path !== '/authors')) {
    expect(count(path)).toBe(1)
  }
  expect(count('/shopping-lists/open')).toBe(1)
})

it('starts once for each session and ignores late results from a replaced login with the same token', async () => {
  const staleUnits = deferred()
  const staleShopping = deferred()
  overrides.set('/config/food', () => staleUnits.promise)
  overrides.set('/shopping-lists/8', () => staleShopping.promise)
  hasShoppingList = true
  localStorage.setItem('jucans.current-shopping-list.1', '8')
  await start('/projects')
  await reveal()
  const auth = useAuthStore(pinia)
  const bootstrap = useAppBootstrapStore(pinia)
  const shopping = useActiveShoppingListStore(pinia)
  const first = bootstrap.initialize()
  expect(count('/shopping-lists/8')).toBe(1)

  overrides.delete('/config/food')
  hasShoppingList = false
  await auth.login({ username: account.username, pin: '1234' })
  await flushPromises()
  await bootstrap.initialize()
  expect(shopping.list).toBeNull()
  expect(shopping.openLists).toEqual([])
  expect(useFoodUnitsStore(pinia).data).toEqual(units)
  staleUnits.resolve(json({ units: { obsolete: { name: 'Old', label: 'old', aliases: [] } } }))
  staleShopping.resolve(json({ data: shoppingDetail }))
  await first
  expect(shopping.list).toBeNull()
  expect(useFoodUnitsStore(pinia).data).toEqual(units)
  for (const path of Object.keys(catalogs)) expect(count(path)).toBe(2)
  expect(count('/shopping-lists/open')).toBe(2)

  await auth.logout()
  await flushPromises()
  await bootstrap.initialize()
  expect(useFoodUnitsStore(pinia).status).toBe('idle')
  expect(shopping.loaded).toBe(false)
  expect(count('/shopping-lists/open')).toBe(2)
  await auth.login({ username: 'maria', pin: '1234' })
  await flushPromises()
  await bootstrap.initialize()
  expect(auth.user?.id).toBe(2)
  expect(count('/shopping-lists/open')).toBe(3)
  for (const path of Object.keys(catalogs)) {
    expect(count(path)).toBe(3)
    expect(
      requests()
        .filter((call) => call.path === path)
        .at(-1)?.auth,
    ).toBe('Bearer maria-token')
  }
})
