// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

const mocks = vi.hoisted(() => ({
  getOpen: vi.fn(),
  getList: vi.fn(),
  getConfig: vi.fn(),
  setItemChecked: vi.fn(),
}))
vi.mock('@/services/shoppingApi', () => ({
  shoppingApi: {
    getOpen: mocks.getOpen,
    getList: mocks.getList,
    setItemChecked: mocks.setItemChecked,
  },
}))
vi.mock('@/services/foodApi', () => ({ foodApi: { getConfig: mocks.getConfig } }))
let route: {
  name: string
  fullPath: string
  meta: { requiresAdmin?: boolean; shoppingDetail?: boolean }
}
vi.mock('vue-router', () => ({
  useRoute: () => route,
  RouterView: { template: '<div />' },
  RouterLink: { props: ['to'], template: `<a :href="'/' + to.name"><slot /></a>` },
}))
import AppLayout from '@/layouts/AppLayout.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'

import { useAuthStore } from '@/stores/auth'

describe('global shopping shortcut', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('jucans.current-shopping-list.1', '1')
    setActivePinia(createPinia())
    useAuthStore().user = { id: 1, username: 'Owner', avatar: null, is_admin: true }
    route = reactive({ name: 'recipes', fullPath: '/recipes', meta: {} })
    mocks.getOpen
      .mockReset()
      .mockResolvedValue({ data: [{ id: 1, status: 'open', is_creator: true }] })
    mocks.getList.mockReset().mockResolvedValue({
      data: {
        id: 1,
        status: 'open',
        is_creator: true,
        recipes: [],
        items: [
          { id: 1, name: 'Lapte', quantity: null, shopping_category: null, is_checked: false },
        ],
        items_count: 1,
        unchecked_items_count: 1,
        recipes_count: 0,
      },
    })
    mocks.getConfig.mockReset().mockResolvedValue({ units: {} })
    mocks.setItemChecked
      .mockReset()
      .mockResolvedValue({ data: { id: 1, name: 'Lapte', is_checked: true } })
    await useActiveShoppingListStore().load(false, { includeUnits: false })
  })

  it('links straight to the current list on every route and only hides the empty badge', async () => {
    const wrapper = mount(AppLayout, { global: { stubs: { AppDrawer: true } } })
    const shopping = useActiveShoppingListStore()
    try {
      expect(wrapper.get('.app-header__shopping').attributes('href')).toBe('/shopping-list')
      expect(wrapper.get('.app-header__shopping-count').text()).toBe('1')
      for (const name of [
        'projects',
        'admin-ingredients',
        'shopping-list',
        'shopping-list-detail',
      ]) {
        route.name = name
        route.fullPath = '/' + name
        await flushPromises()
        expect(wrapper.find('.app-header__shopping').exists()).toBe(true)
      }
      await shopping.setChecked(1, true)
      await flushPromises()
      expect(wrapper.find('.app-header__shopping').exists()).toBe(true)
      expect(wrapper.find('.app-header__shopping-count').exists()).toBe(false)
      expect(wrapper.find('dialog').exists()).toBe(false)
      expect(mocks.getOpen).toHaveBeenCalledTimes(1)
      expect(mocks.getList).toHaveBeenCalledTimes(1)
      useAuthStore().user = { id: 2, username: 'Other', avatar: null, is_admin: true }
      await flushPromises()
      expect(wrapper.find('.app-header__shopping').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('limits only the full shopping view to a reduced visual viewport at native input scale', async () => {
    const viewport = Object.assign(new EventTarget(), { height: 380, scale: 1 })
    vi.stubGlobal('visualViewport', viewport)
    route.meta.shoppingDetail = true
    const wrapper = mount(AppLayout, { global: { stubs: { AppDrawer: true } } })
    try {
      const page = wrapper.get<HTMLElement>('.app-layout__page')
      expect(page.element.style.getPropertyValue('--shopping-detail-viewport')).toBe('380px')
      viewport.scale = 2
      viewport.dispatchEvent(new Event('resize'))
      await flushPromises()
      expect(page.element.style.getPropertyValue('--shopping-detail-viewport')).toBe('')
      route.meta.shoppingDetail = false
      await flushPromises()
      viewport.scale = 1
      viewport.dispatchEvent(new Event('resize'))
      await flushPromises()
      expect(page.element.style.getPropertyValue('--shopping-detail-viewport')).toBe('')
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })
})
