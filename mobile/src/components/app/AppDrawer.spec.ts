// @vitest-environment happy-dom

import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RouteLocationRaw } from 'vue-router'

import AppDrawer from '@/components/app/AppDrawer.vue'
import { projectsApi } from '@/services/projectsApi'
import { useAuthStore } from '@/stores/auth'
import { useProjectFavoritesStore } from '@/stores/projectFavorites'
import type { Project } from '@/types/projects'

vi.mock('@/services/projectsApi', () => ({
  projectsApi: { favorites: vi.fn(), setFavorite: vi.fn() },
}))

const user = { id: 1, username: 'daniel', avatar: null, is_admin: false }
const sharedProject: Project = {
  id: 12,
  name: 'Shared favorite',
  description: null,
  created_by: 2,
  category_id: 1,
  category: { id: 1, name: 'Home', slug: 'home', sort_order: 0 },
  icon: 'software',
  status: 'active',
  last_activity_at: '2026-12-01T12:00:00Z',
  progress_type: 'completion',
  default_execution_type: 'one_time',
}

function destination(link: VueWrapper): RouteLocationRaw {
  return (link.props() as { to: RouteLocationRaw }).to
}

describe('AppDrawer', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useAuthStore().user = user
    vi.resetAllMocks()
  })

  function mountDrawer() {
    return mount(AppDrawer, {
      props: {
        open: true,
        username: 'daniel',
        avatar: null,
        loggingOut: false,
        updatingAvatar: false,
        avatarError: '',
      },
      global: {
        stubs: {
          RouterLink: RouterLinkStub,
        },
      },
    })
  }

  it('puts Shopping at the top level and groups only public food links for a non-admin', () => {
    const wrapper = mountDrawer()
    const menu = wrapper.get('nav')
    expect(menu.findAll('summary').map((summary) => summary.text())).toEqual(['Mâncare'])
    expect(menu.getComponent(RouterLinkStub).props('to')).toEqual({ name: 'home' })

    const food = menu.get<HTMLDetailsElement>('details')
    expect(food.element.open).toBe(false)
    expect(food.findAllComponents(RouterLinkStub).map(destination)).toEqual([
      { name: 'recipes' },
      { name: 'recipe-favorites' },
    ])
    expect(menu.findAllComponents(RouterLinkStub).slice(0, 5).map(destination)).toEqual([
      { name: 'home' },
      { name: 'projects' },
      { name: 'notes' },
      { name: 'finance' },
      { name: 'shopping-lists' },
    ])
    wrapper.unmount()
  })

  it('keeps the restricted destinations under the appropriate collapsible sections for admins', () => {
    useAuthStore().user = { ...user, is_admin: true }
    const wrapper = mountDrawer()
    const [food, administration] = wrapper.findAll<HTMLDetailsElement>('details')
    expect(food!.get('summary').text()).toBe('Mâncare')
    expect(administration!.get('summary').text()).toBe('Administration')
    expect(administration!.element.open).toBe(false)
    expect(food!.findAllComponents(RouterLinkStub).map(destination)).toEqual([
      { name: 'recipes' },
      { name: 'recipe-favorites' },
      { name: 'recipe-create' },
      { name: 'diets-lists' },
    ])
    expect(administration!.findAllComponents(RouterLinkStub).map(destination)).toEqual([
      { name: 'meditation' },
      { name: 'admin-authors' },
      { name: 'admin-ingredients' },
      { name: 'admin-recipe-reviews' },
    ])
    wrapper.unmount()
  })

  it('reuses bootstrapped favorites on open and collapse and reacts to writes, archive and access loss', async () => {
    const store = useProjectFavoritesStore()
    vi.mocked(projectsApi.favorites).mockResolvedValue({ data: [] })
    await store.load()
    const wrapper = mountDrawer()
    expect(wrapper.findAll('summary').map((summary) => summary.text())).toEqual(['Mâncare'])

    vi.mocked(projectsApi.setFavorite).mockResolvedValue({
      data: { ...sharedProject, is_favorite: true },
    })
    await store.toggle(sharedProject)
    await flushPromises()
    const section = wrapper.get<HTMLDetailsElement>('details:first-of-type')
    expect(section.element.open).toBe(true)
    expect(wrapper.findAll('summary').map((summary) => summary.text())).toEqual([
      'Proiecte favorite',
      'Mâncare',
    ])
    const link = section.getComponent(RouterLinkStub)
    expect(link.props('to')).toEqual({ name: 'project-detail', params: { id: sharedProject.id } })
    expect(link.text()).toBe('💻Shared favorite')
    await link.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    section.element.open = false
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(section.element.open).toBe(false)
    section.element.open = true

    vi.mocked(projectsApi.setFavorite).mockResolvedValue({
      data: { ...sharedProject, is_favorite: false },
    })
    await store.toggle(sharedProject)
    await flushPromises()
    expect(wrapper.text()).not.toContain('Proiecte favorite')

    const otherProject = {
      ...sharedProject,
      id: 13,
      name: 'Another shared project',
      is_favorite: true,
    }
    store.synchronize({
      ...sharedProject,
      id: 14,
      name: 'Archived',
      is_favorite: true,
      status: 'archived',
    })
    store.synchronize(otherProject)
    await flushPromises()
    expect(wrapper.text()).not.toContain('Archived')
    expect(wrapper.text()).toContain(otherProject.name)
    store.evict(otherProject.id)
    await flushPromises()
    expect(wrapper.text()).not.toContain('Proiecte favorite')
    expect(projectsApi.favorites).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
