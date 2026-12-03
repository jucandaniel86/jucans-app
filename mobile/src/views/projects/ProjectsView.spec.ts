// @vitest-environment happy-dom
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import ProjectsView from './ProjectsView.vue'
import ProjectFormView from './ProjectFormView.vue'
import { ApiError } from '@/services/api'
import { projectsApi } from '@/services/projectsApi'
import type { Project } from '@/types/projects'

vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: { id: 1 } }) }))
vi.mock('@/stores/notifications', () => ({
  useNotificationStore: () => ({ success: vi.fn(), apiError: vi.fn() }),
}))
vi.mock('@/services/projectsApi', () => ({
  projectsApi: {
    list: vi.fn(),
    favorites: vi.fn(),
    setFavorite: vi.fn(),
    categories: vi.fn(),
    previewImport: vi.fn(),
    confirmImport: vi.fn(),
  },
}))

const category = { id: 4, name: 'Sănătate', slug: 'sanatate', sort_order: 4 }
const project: Project = {
  id: 54,
  name: 'Arnold',
  description: null,
  category_id: category.id,
  category,
  icon: 'heart',
  progress_type: 'completion',
  default_execution_type: 'one_time',
  status: 'active',
  created_by: 1,
  last_activity_at: '2026-11-28T10:00:00Z',
  note_template: null,
}
const documentJson = {
  schema_version: 1,
  import_type: 'project',
  project_name: 'Arnold',
  settings: { general: {} },
  tasks: [],
}
const hosts: ReturnType<typeof mount>[] = []

async function openProjects() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/projects', name: 'projects', component: ProjectsView },
      { path: '/projects/create', name: 'project-create', component: ProjectFormView },
      { path: '/projects/:id', name: 'project-detail', component: { template: '<p />' } },
    ],
  })
  await router.push('/projects')
  const host = mount(RouterView, {
    attachTo: document.body,
    global: { plugins: [createPinia(), router] },
  })
  hosts.push(host)
  await flushPromises()
  const menu = host.get('.projects-actions')
  ;(menu.element as HTMLDetailsElement).open = true
  return { router, host, menu }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(projectsApi.list).mockResolvedValue({
    data: [],
    meta: {
      current_page: 1,
      last_page: 2,
      per_page: 30,
      total: 31,
      from: 1,
      to: 30,
      links: [],
      path: '/projects',
    },
  })
  vi.mocked(projectsApi.categories).mockResolvedValue({ data: [category] })
  vi.mocked(projectsApi.favorites).mockResolvedValue({ data: [] })
  vi.mocked(projectsApi.previewImport).mockResolvedValue({
    data: {
      project_name: 'Arnold',
      settings: { general: { progress_type: 'completion', default_execution_type: 'one_time' } },
      tasks: [],
    },
  })
})
afterEach(() => {
  hosts.splice(0).forEach((host) => host.unmount())
})

it('opens the existing project form from the header menu', async () => {
  const { router, host, menu } = await openProjects()
  expect(menu.get('a').text()).toBe('Proiect nou')
  await menu.get('a').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('project-create')
  expect(host.findComponent(ProjectFormView).exists()).toBe(true)
})

it.each([0, 503])(
  'preserves edits on validation errors and reuses the confirmation key after status %i',
  async (status) => {
    const { host, menu } = await openProjects()
    await menu.get('button').trigger('click')
    const dialog = new DOMWrapper(document.querySelector('dialog')!)
    const json = dialog.get('textarea')
    const submit = () => dialog.get('form').trigger('submit')
    const input = JSON.stringify(documentJson)

    vi.mocked(projectsApi.previewImport).mockRejectedValueOnce(
      new ApiError('Invalid', 422, { project_name: ['Completează numele.'] }),
    )
    await json.setValue(input)
    await submit()
    await flushPromises()
    expect(dialog.text()).toContain('project_name')
    expect(json.element.value).toBe(input)
    await submit()
    await flushPromises()
    expect(dialog.text()).toContain('Arnold')

    await dialog.get('.project-import__edit').trigger('click')
    await json.setValue(`${input}\n`)
    expect(dialog.find('[aria-label="Previzualizare proiect"]').exists()).toBe(false)
    await submit()
    await flushPromises()
    await dialog.get('.project-import__selectors select').setValue('4')
    await dialog.findAll('select')[1]!.setValue('heart')

    vi.mocked(projectsApi.confirmImport)
      .mockRejectedValueOnce(new ApiError('Uncertain', status))
      .mockResolvedValueOnce({ data: project })
    await submit()
    await flushPromises()
    expect(dialog.text()).toContain('Reîncearcă confirmarea')
    expect(json.element.value).toBe(`${input}\n`)
    expect(json.attributes('disabled')).toBeDefined()
    await dialog.get('header button').trigger('click')
    await menu.get('button').trigger('click')
    await submit()
    await flushPromises()

    const [first, second] = vi.mocked(projectsApi.confirmImport).mock.calls
    expect(first![0]).toEqual({ document: documentJson, category_id: 4, icon: 'heart' })
    expect(second![0]).toEqual(first![0])
    expect(second![1]).toBe(first![1])
    expect(host.get('.projects-category h2').text()).toContain('Sănătate')
    expect(host.get('.projects-category .project-card').text()).toContain('Arnold')
    expect(projectsApi.list).toHaveBeenCalledTimes(1)
    expect(projectsApi.categories).toHaveBeenCalledTimes(1)
  },
)

it('collapses categories locally and keeps favorite toggles separate from navigation', async () => {
  const secondCategory = { id: 2, name: 'Casă', slug: 'casa', sort_order: 2 }
  const shared = {
    ...project,
    id: 52,
    name: 'Casă nouă',
    category: secondCategory,
    category_id: 2,
    created_by: 2,
    is_favorite: true,
  }
  vi.mocked(projectsApi.list).mockImplementation(async () => ({
    data: [project, shared],
    meta: {
      current_page: 1,
      last_page: 1,
      total: 2,
      per_page: 30,
      from: 1,
      to: 2,
      path: '/projects',
      links: [],
    },
  }))
  vi.mocked(projectsApi.favorites).mockResolvedValue({ data: [shared] })
  vi.mocked(projectsApi.setFavorite).mockResolvedValue({ data: { ...project, is_favorite: true } })
  const { host, router } = await openProjects()
  const groups = host.findAll<HTMLDetailsElement>('.projects-category')
  expect(groups[0]!.get('h2').text()).toContain('Casă')
  expect(groups[1]!.get('h2').text()).toContain('Sănătate')
  expect(groups.every((group) => group.element.open)).toBe(true)
  groups[1]!.element.open = false
  await groups[1]!.trigger('toggle')
  expect(groups[1]!.element.open).toBe(false)
  groups[1]!.element.open = true
  await groups[1]!.trigger('toggle')
  expect(groups[1]!.element.open).toBe(true)
  expect(projectsApi.list).toHaveBeenCalledTimes(1)
  expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
  expect(host.get('[aria-label="Favorit: Casă nouă"]').attributes('aria-pressed')).toBe('true')
  const star = host.get('[aria-label="Favorit: Arnold"]')
  expect(star.attributes('aria-pressed')).toBe('false')
  await star.trigger('click')
  await flushPromises()
  expect(star.attributes('aria-pressed')).toBe('true')
  expect(router.currentRoute.value.name).toBe('projects')
  expect(projectsApi.setFavorite).toHaveBeenCalledExactlyOnceWith(54, true)
  expect(projectsApi.list).toHaveBeenCalledTimes(1)
  expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
  await host.get('#listed-project-54').trigger('click')
  await flushPromises()
  expect(router.currentRoute.value.name).toBe('project-detail')
})

it('searches paginated projects without eagerly filling category groups', async () => {
  const page = (number: number, data: Project[], lastPage: number) => ({
    data,
    meta: {
      current_page: number,
      last_page: lastPage,
      total: 31,
      per_page: 30,
      from: 1,
      to: 30,
      path: '/projects',
      links: [],
    },
  })
  vi.mocked(projectsApi.list)
    .mockResolvedValueOnce(page(1, [project], 2))
    .mockResolvedValueOnce(page(1, [{ ...project, id: 1, name: 'Home first' }], 2))
    .mockResolvedValueOnce(page(2, [{ ...project, id: 2, name: 'Home second' }], 2))
  const { host } = await openProjects()
  vi.useFakeTimers()
  try {
    await host.get('input[type="search"]').setValue(' Home ')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    expect(vi.mocked(projectsApi.list).mock.calls).toEqual([
      ['active', 1],
      ['active', 1, 30, false, 'Home'],
    ])
    expect(host.text()).toContain('Home first')
    expect(host.text()).not.toContain('Arnold')
    expect(host.text()).not.toContain('Home second')
    await host
      .findAll('button')
      .find((button) => button.text() === 'Mai multe proiecte')!
      .trigger('click')
    await flushPromises()
    expect(projectsApi.list).toHaveBeenLastCalledWith('active', 2, 30, false, 'Home')
    expect(host.text()).toContain('Home first')
    expect(host.text()).toContain('Home second')
    expect(host.findAll('.projects-category')).toHaveLength(1)
    expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
