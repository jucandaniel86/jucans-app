// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getOpen: vi.fn(),
  getList: vi.fn(),
  setItemChecked: vi.fn(),
  closeList: vi.fn(),
  getConfig: vi.fn(),
}))
vi.mock('@/services/shoppingApi', () => ({ shoppingApi: mocks }))
vi.mock('@/services/foodApi', () => ({ foodApi: { getConfig: mocks.getConfig } }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' },
}))
import ShoppingListView from '@/views/ShoppingListView.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'

const initial = {
  id: 1,
  status: 'open',
  is_creator: true,
  items_count: 2,
  recipes_count: 1,
  unchecked_items_count: 2,
  items: [
    {
      id: 1,
      name: 'Roșii',
      quantity: '1.500',
      unit: 'kilogram',
      is_checked: false,
      shopping_category: { id: 1, name: 'Legume', emoji: '🥬', sort_order: 1 },
    },
    {
      id: 2,
      name: 'Ouă',
      quantity: '6.000',
      unit: 'piece',
      is_checked: false,
      shopping_category: { id: 2, name: 'Lactate', emoji: '🥛', sort_order: 2 },
    },
  ],
}

describe('shared shopping checkbox interaction', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.setItem('jucans.current-shopping-list.1', '1')
    useAuthStore().user = { id: 1, username: 'Daniel', avatar: null, is_admin: false }
    const server = structuredClone(initial)
    mocks.getOpen.mockReset().mockImplementation(async () => ({ data: [structuredClone(server)] }))
    mocks.getList.mockReset().mockImplementation(async () => ({ data: structuredClone(server) }))
    mocks.closeList.mockReset()
    mocks.getConfig
      .mockReset()
      .mockResolvedValue({ units: { kilogram: { label: 'kg' }, piece: { label: 'buc' } } })
    mocks.setItemChecked
      .mockReset()
      .mockImplementation(async (_listId: number, id: number, checked: boolean) => {
        const item = server.items.find((item) => item.id === id)!
        item.is_checked = checked
        server.unchecked_items_count = server.items.filter((item) => !item.is_checked).length
        return { data: structuredClone(item) }
      })
  })

  it('checks and unchecks products from both detail tabs', async () => {
    const full = mount(ShoppingListView)
    await flushPromises()
    await full.get('#shopping-item-1').setValue(true)
    await flushPromises()
    expect(full.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50')
    await full
      .findAll('[role="tab"]')
      .find((button) => button.text().includes('Cumpărate'))!
      .trigger('click')
    await full.get('#shopping-item-1').setValue(false)
    await flushPromises()
    expect(full.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('0')
    expect(mocks.setItemChecked.mock.calls).toEqual([
      [1, 1, true],
      [1, 1, false],
    ])
    full.unmount()
  })

  it('moves optimistically, disables the moved checkbox and restores the category on failure', async () => {
    let reject!: (error: Error) => void
    mocks.setItemChecked.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail
      }),
    )
    const full = mount(ShoppingListView)
    await flushPromises()
    const panel = full.get('[data-shopping-detail-items]').element
    panel.scrollTop = 20
    await full.find('input[aria-label="Marchează ca cumpărat: Roșii"]').setValue(true)
    expect(full.get('[role="tab"][aria-selected="true"]').text()).toContain('De cumpărat')
    expect(panel.scrollTop).toBe(20)
    expect(full.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50')
    await full
      .findAll('[role="tab"]')
      .find((button) => button.text().includes('Cumpărate'))!
      .trigger('click')
    expect(full.find('.shopping-list__purchased').text()).toContain('Roșii')
    expect(full.find('.shopping-list__purchased input').attributes('disabled')).toBeDefined()
    reject(new Error('offline'))
    await flushPromises()
    expect(full.find('.shopping-list__purchased').exists()).toBe(false)
    expect(full.get('[role="tab"][aria-selected="true"]').text()).toContain('Cumpărate')
    expect(full.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('0')
    expect(useNotificationStore().notifications.at(-1)?.message).toContain(
      'Nu am putut salva modificarea',
    )
    await full
      .findAll('[role="tab"]')
      .find((button) => button.text().includes('De cumpărat'))!
      .trigger('click')
    expect(full.find('input[aria-label="Marchează ca cumpărat: Roșii"]').element).toHaveProperty(
      'checked',
      false,
    )
    full.unmount()
  })

  it('marks 100% without closing the list or changing the selected tab', async () => {
    const full = mount(ShoppingListView)
    await flushPromises()
    await full.get('#shopping-item-1').setValue(true)
    await full.get('#shopping-item-2').setValue(true)
    await flushPromises()
    expect(full.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('100')
    expect(full.find('.shopping-list__progress--complete').exists()).toBe(true)
    expect(full.get('[role="tab"][aria-selected="true"]').text()).toContain('De cumpărat (0)')
    expect(full.find('.shopping-list__close').exists()).toBe(true)
    expect(mocks.closeList).not.toHaveBeenCalled()
    expect(mocks.getOpen).toHaveBeenCalledTimes(1)
    expect(mocks.getList).toHaveBeenCalledTimes(1)
    full.unmount()
  })
})
