// @vitest-environment happy-dom
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  getOpen: vi.fn(),
  getList: vi.fn(),
  createOwn: vi.fn(),
}))
vi.mock('@/services/shoppingApi', () => ({ shoppingApi: mocks }))
vi.mock('@/services/foodApi', () => ({
  foodApi: { getConfig: vi.fn().mockResolvedValue({ units: {} }) },
}))
import ShoppingListsView from '@/views/ShoppingListsView.vue'

const history = {
  id: 2,
  name: null,
  status: 'closed',
  closed_at: '2026-09-28T12:00:00Z',
  items_count: 18,
  recipes_count: 4,
  unchecked_items_count: 0,
}
function render(showHistory = true) {
  return mount(ShoppingListsView, {
    props: { showHistory },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

describe('shopping history', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mocks.list.mockReset().mockResolvedValue({ data: [], meta: { current_page: 1, last_page: 1 } })
    mocks.getOpen.mockReset()
    mocks.getList.mockReset()
  })

  it('opens history directly without requesting the open-list collection', async () => {
    const wrapper = render()
    await flushPromises()
    expect(wrapper.text()).toContain('Nu există liste în istoric.')
    expect(mocks.list).toHaveBeenCalledExactlyOnceWith(1, true)
    expect(mocks.getOpen).not.toHaveBeenCalled()
    expect(mocks.getList).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('preserves closed-list dates, names, and links across history pages', async () => {
    mocks.list
      .mockResolvedValueOnce({ data: [history], meta: { current_page: 1, last_page: 2 } })
      .mockResolvedValueOnce({
        data: [{ ...history, id: 3, name: 'Weekend' }],
        meta: { current_page: 2, last_page: 2 },
      })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.text()).toContain('28 septembrie 2026')
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Mai multe liste')!
      .trigger('click')
    await flushPromises()
    expect(mocks.list).toHaveBeenLastCalledWith(2, true)
    expect(wrapper.text()).toContain('Weekend')
    expect(
      wrapper
        .findAllComponents(RouterLinkStub)
        .filter((link) => link.classes().includes('shopping-lists__link'))
        .map((link) => link.props('to')),
    ).toEqual([
      { name: 'shopping-list-detail', params: { id: 2 } },
      { name: 'shopping-list-detail', params: { id: 3 } },
    ])
    wrapper.unmount()
  })

  it('allows retry after a load failure', async () => {
    mocks.list.mockRejectedValueOnce(new Error('offline'))
    const wrapper = render()
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Încearcă din nou')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    wrapper.unmount()
  })
})

it('allows creation alongside the current list and switches only on explicit selection', async () => {
  setActivePinia(createPinia())
  const first = {
    ...history,
    id: 1,
    status: 'open',
    visibility: 'private',
    is_creator: true,
    closed_at: null,
    items: [],
  }
  const second = { ...first, id: 3 }
  const shopping = useActiveShoppingListStore()
  mocks.list.mockResolvedValue({ data: [history], meta: { current_page: 1, last_page: 1 } })
  mocks.getOpen.mockResolvedValue({ data: [first] })
  mocks.getList.mockResolvedValueOnce({ data: first }).mockResolvedValueOnce({ data: second })
  mocks.createOwn.mockResolvedValue({ data: second })
  await shopping.selectList(first.id)
  const wrapper = render(false)
  await flushPromises()

  const create = wrapper
    .findAll('button')
    .find((button) => button.text() === 'Creează o listă nouă')!
  expect(create.attributes('disabled')).toBeUndefined()
  await create.trigger('click')
  await flushPromises()
  expect(shopping.selectedId).toBe(first.id)
  expect(wrapper.findAll('.shopping-lists__row')).toHaveLength(2)
  expect(wrapper.get('.shopping-lists__row--current strong').text()).toContain('#1')

  await wrapper
    .get('button[aria-label="Folosește lista: Lista de cumpărături #3"]')
    .trigger('click')
  await flushPromises()
  expect(shopping.selectedId).toBe(second.id)
  expect(wrapper.get('.shopping-lists__row--current strong').text()).toContain('#3')
  expect(wrapper.findAll('.shopping-lists__current')).toHaveLength(1)

  await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'End' })
  expect(wrapper.get('[aria-selected="true"]').text()).toContain('Istoric')
  expect(wrapper.get('[role="tabpanel"]').text()).toContain('28 septembrie 2026')
  wrapper.unmount()
})
