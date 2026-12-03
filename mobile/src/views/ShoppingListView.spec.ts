// @vitest-environment happy-dom

import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/auth'
import type { ShoppingItem } from '@/types/shopping'

const mocks = vi.hoisted(() => ({
  getOpen: vi.fn(),
  getList: vi.fn(),
  getConfig: vi.fn(),
  categories: vi.fn(),
  addManualItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
}))
vi.mock('@/services/shoppingApi', () => ({ shoppingApi: mocks }))
vi.mock('@/services/foodApi', () => ({ foodApi: { getConfig: mocks.getConfig } }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' },
}))

import ShoppingListView from '@/views/ShoppingListView.vue'

const vegetables = { id: 2, name: 'Legume & fructe', emoji: '🥬', sort_order: 1 }
const dairy = { id: 1, name: 'Lactate & ouă', emoji: '🥛', sort_order: 2 }
function item(
  id: number,
  name: string,
  quantity: string | null,
  unit: string | null,
  category: ShoppingItem['shopping_category'],
): ShoppingItem {
  return {
    id,
    ingredient_id: id,
    name,
    quantity,
    unit,
    shopping_category: category,
    calculated_quantity: '999.000',
    is_checked: false,
    quantity_overridden: true,
  }
}
const items = [
  item(1, 'Lapte', '750.000', 'gram', dairy),
  item(2, 'Roșii', '1.500', 'kilogram', vegetables),
  item(3, 'Ceapă', '3.000', 'piece', vegetables),
  item(4, 'Cimbru', null, 'gram', null),
  item(5, 'Smântână', '500.000', 'milliliter', dairy),
]

describe('ShoppingListView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.setItem('jucans.current-shopping-list.1', '1')
    useAuthStore().user = { id: 1, username: 'Daniel', avatar: null, is_admin: false }
    vi.clearAllMocks()
    mocks.getOpen.mockResolvedValue({ data: [] })
    mocks.categories.mockResolvedValue({ data: [] })
    mocks.getList.mockResolvedValue({
      data: { id: 1, status: 'open', is_creator: true, items, items_count: 5, recipes_count: 3 },
    })
    mocks.getConfig.mockResolvedValue({
      units: {
        gram: { label: 'g' },
        kilogram: { label: 'kg' },
        milliliter: { label: 'ml' },
        piece: { label: 'buc' },
      },
    })
  })

  it('shows a loading state and then an empty list without creating one', async () => {
    const wrapper = mount(ShoppingListView)
    expect(wrapper.find('[role="status"]').text()).toContain('Se încarcă lista')
    await flushPromises()
    expect(wrapper.text()).toContain('Nu ai liste deschise.')
    expect(wrapper.get('.shopping-list__state a').text()).toBe('Liste de cumpărături')
    expect(mocks.getOpen).toHaveBeenCalledTimes(1)
    expect(mocks.getConfig).not.toHaveBeenCalled()
  })

  it('links to management when open lists have no current selection', async () => {
    localStorage.removeItem('jucans.current-shopping-list.1')
    mocks.getOpen.mockResolvedValue({
      data: [1, 2].map((id) => ({ id, status: 'open', is_creator: true, name: null })),
    })
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    expect(wrapper.get('.shopping-list__state').text()).toContain('Alege lista curentă.')
    expect(wrapper.get('.shopping-list__state a').text()).toBe('Liste de cumpărături')
    expect(mocks.getList).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('renders category order, Romanian alphabetical item order and localized user quantities', async () => {
    mocks.getOpen.mockResolvedValue({ data: [{ id: 1, status: 'open', is_creator: true }] })
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuetext')).toBe(
      '0 din 5 produse cumpărate · 0%',
    )
    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([
      'De cumpărat (5)',
      'Cumpărate (0)',
      'Rețete (3)',
    ])
    expect(wrapper.findAll('.shopping-list__group h2').map((heading) => heading.text())).toEqual([
      '🥬 Legume & fructe',
      '🥛 Lactate & ouă',
      '📦 Diverse',
    ])
    expect(wrapper.findAll('li strong').map((name) => name.text())).toEqual([
      'Ceapă',
      'Roșii',
      'Lapte',
      'Smântână',
      'Cimbru',
    ])
    expect(wrapper.findAll('.shopping-list__quantity').map((quantity) => quantity.text())).toEqual([
      '3 buc',
      '1,5 kg',
      '750 g',
      '500 ml',
    ])
    const thyme = wrapper.findAll('li').find((row) => row.text().includes('Cimbru'))!
    expect(thyme.text()).toBe('Cimbru')
    expect(thyme.find('.shopping-list__quantity').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('999')
    expect(wrapper.text()).not.toContain('kilogram')
  })

  it('handles an existing list with no items', async () => {
    mocks.getOpen.mockResolvedValue({ data: [{ id: 1, status: 'open', is_creator: true }] })
    mocks.getList.mockResolvedValue({
      data: {
        id: 1,
        status: 'open',
        is_creator: true,
        items: [],
        items_count: 0,
        recipes_count: 1,
      },
    })
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuetext')).toBe(
      '0 din 0 produse cumpărate · 0%',
    )
    expect(wrapper.findAll('[role="tab"]').at(-1)?.text()).toBe('Rețete (1)')
    expect(wrapper.text()).toContain('Lista de cumpărături este goală.')
  })

  it('shows load errors with a working retry', async () => {
    mocks.getOpen.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    const error = wrapper.get('[role="alert"]')
    expect(error.text()).toContain('Nu am putut încărca lista')
    expect(wrapper.get('.shopping-list__menu-actions a').text()).toBe('Istoric cumpărături')
    await error.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(mocks.getOpen).toHaveBeenCalledTimes(2)
  })

  it('reuses initialized shopping state when reopened', async () => {
    const first = mount(ShoppingListView)
    await flushPromises()
    first.unmount()
    const next = mount(ShoppingListView)
    await flushPromises()
    expect(mocks.getOpen).toHaveBeenCalledTimes(1)
    expect(next.text()).toContain('Nu ai liste deschise.')
    next.unmount()
  })

  it('updates progress after adding, editing and deleting a manual product without reloading', async () => {
    const manual = { ...item(9, 'Sare', null, null, null), ingredient_id: null }
    const checked = { ...items[0]!, is_checked: true }
    mocks.getOpen.mockResolvedValue({ data: [{ id: 1, status: 'open', is_creator: true }] })
    mocks.getList.mockResolvedValue({
      data: {
        id: 1,
        status: 'open',
        is_creator: true,
        items: [checked],
        items_count: 1,
        recipes_count: 0,
      },
    })
    mocks.addManualItem.mockResolvedValue({ data: manual })
    mocks.updateItem.mockResolvedValue({ data: { ...manual, quantity: '2.000' } })
    mocks.deleteItem.mockResolvedValue(undefined)
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    const progress = () => wrapper.get('[role="progressbar"]').attributes('aria-valuenow')
    expect(progress()).toBe('100')
    await wrapper.get('.shopping-quick-add__action').trigger('click')
    await wrapper.get('.shopping-quick-add input[name="name"]').setValue('Sare')
    await wrapper.get('.shopping-quick-add form').trigger('submit')
    await flushPromises()
    expect(progress()).toBe('50')
    await wrapper.get('[aria-label="Editează Sare"]').trigger('click')
    const form = wrapper.get('.shopping-item__editor')
    await form.findAll('input')[1]!.setValue('2')
    await form.trigger('submit')
    await flushPromises()
    expect(mocks.updateItem).toHaveBeenCalledExactlyOnceWith(1, 9, {
      name: 'Sare',
      quantity: 2,
      unit: null,
      shopping_category_id: null,
    })
    expect(progress()).toBe('50')
    await wrapper.get('[aria-label="Editează Sare"]').trigger('click')
    await wrapper.get('.shopping-item__delete').trigger('click')
    await wrapper.findAll('.shopping-item__confirm button').at(-1)!.trigger('click')
    await flushPromises()
    expect(progress()).toBe('100')
    expect(mocks.deleteItem).toHaveBeenCalledExactlyOnceWith(1, 9)
    expect(mocks.addManualItem).toHaveBeenCalledTimes(1)
    expect(mocks.categories).toHaveBeenCalledTimes(1)
    expect(mocks.getOpen).toHaveBeenCalledTimes(1)
    expect(mocks.getList).toHaveBeenCalledTimes(1)
    expect(mocks.getConfig).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
