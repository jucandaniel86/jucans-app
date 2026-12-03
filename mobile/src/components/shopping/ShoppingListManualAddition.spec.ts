// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActiveShoppingList, ManualShoppingItemInput, ShoppingItem } from '@/types/shopping'

const mocks = vi.hoisted(() => ({
  getOpen: vi.fn(),
  getList: vi.fn(),
  addManualItem: vi.fn(),
  getConfig: vi.fn(),
}))
vi.mock('@/services/shoppingApi', () => ({ shoppingApi: mocks }))
vi.mock('@/services/foodApi', () => ({ foodApi: { getConfig: mocks.getConfig } }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' },
}))
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import ShoppingListView from '@/views/ShoppingListView.vue'

describe('shared manual shopping additions', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const server: ActiveShoppingList = {
      id: 1,
      status: 'open',
      name: null,
      visibility: 'private',
      created_by: 1,
      creator: { id: 1, name: 'Owner', username: 'owner', avatar: null },
      is_shared_with_me: false,
      created_at: null,
      closed_at: null,
      items_count: 1,
      recipes_count: 0,
      unchecked_items_count: 1,
      items: [
        {
          id: 1,
          name: 'Lapte',
          ingredient_id: null,
          calculated_quantity: null,
          quantity_overridden: false,
          quantity: '1.000',
          unit: 'liter',
          is_checked: false,
          shopping_category: null,
        },
      ],
      is_creator: true,
      recipes: [],
    }
    mocks.getOpen.mockReset().mockImplementation(async () => ({ data: [structuredClone(server)] }))
    mocks.getList.mockReset().mockImplementation(async () => ({ data: structuredClone(server) }))
    mocks.getConfig.mockReset().mockResolvedValue({ units: { liter: { label: 'l' } } })
    mocks.addManualItem
      .mockReset()
      .mockImplementation(async (_listId: number, input: ManualShoppingItemInput) => {
        const item: ShoppingItem = {
          ...input,
          id: server.items.length + 1,
          ingredient_id: null,
          calculated_quantity: null,
          quantity: input.quantity === null ? null : input.quantity.toFixed(3),
          shopping_category: null,
          is_checked: false,
          quantity_overridden: true,
        }
        server.items.push(item)
        server.items_count++
        server.unchecked_items_count++
        return { data: item }
      })
  })

  it('adds a product through the detail without refetching the list', async () => {
    await useActiveShoppingListStore().selectList(1)
    const view = mount(ShoppingListView)
    await flushPromises()
    await view.get('.shopping-quick-add__action').trigger('click')
    await view.get('input[name="name"]').setValue('Dero')
    await view.get('input[name="quantity"]').setValue('2')
    await view.get('.shopping-quick-add form').trigger('submit')
    await flushPromises()
    expect(mocks.addManualItem).toHaveBeenCalledTimes(1)
    expect(mocks.getList).toHaveBeenCalledTimes(1)
    expect(view.text()).toContain('Dero')
    view.unmount()
  })
})
