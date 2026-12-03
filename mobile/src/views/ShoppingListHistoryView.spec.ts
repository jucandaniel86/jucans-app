// @vitest-environment happy-dom
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  getList: vi.fn(),
  getOpen: vi.fn(),
  detachUser: vi.fn(),
  exportText: vi.fn(),
  getUsers: vi.fn(),
  getShareableUsers: vi.fn(),
  replace: vi.fn(),
  closeList: vi.fn(),
  getConfig: vi.fn(),
  setItemChecked: vi.fn(),
  addManualItem: vi.fn(),
  push: vi.fn(),
  route: { params: { id: '2' } },
}))
vi.mock('@/services/shoppingApi', () => ({ shoppingApi: mocks }))
vi.mock('@/services/foodApi', () => ({ foodApi: { getConfig: mocks.getConfig } }))
vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  RouterLink: { template: '<a><slot /></a>' },
}))
import ShoppingListView from '@/views/ShoppingListView.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'
import type { ActiveShoppingList } from '@/types/shopping'
import ShoppingListSharing from '@/components/shopping/ShoppingListSharing.vue'

const item = {
  id: 3,
  name: 'Lapte',
  quantity: '500.000',
  unit: 'milliliter',
  is_checked: true,
  shopping_category: null,
}
const closed = {
  is_creator: true,
  id: 2,
  name: null,
  status: 'closed',
  closed_at: '2026-09-28T12:00:00Z',
  items: [item],
  items_count: 1,
  recipes_count: 1,
  unchecked_items_count: 0,
}

describe('shopping list history and closing', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useAuthStore().user = { id: 1, username: 'Daniel', avatar: null, is_admin: false }
    mocks.route.params.id = '2'
    mocks.getList.mockReset().mockResolvedValue({ data: structuredClone(closed) })
    mocks.getOpen.mockReset().mockResolvedValue({ data: [] })
    mocks.closeList.mockReset().mockResolvedValue({ data: closed })
    mocks.getConfig.mockReset().mockResolvedValue({ units: { milliliter: { label: 'ml' } } })
    mocks.push.mockReset()
    mocks.setItemChecked.mockReset()
    mocks.addManualItem.mockReset()
    mocks.detachUser.mockReset().mockResolvedValue(undefined)
    mocks.exportText.mockReset().mockResolvedValue({ status: 204, text: '' })
    mocks.getUsers.mockReset().mockResolvedValue({ data: [] })
    mocks.getShareableUsers.mockReset().mockResolvedValue({ data: [] })
    mocks.replace.mockReset()
  })
  it('renders history read-only with checked state, date and quantities without replacing active data', async () => {
    const shopping = useActiveShoppingListStore()
    shopping.list = { ...closed, id: 1, status: 'open' } as ActiveShoppingList
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe('28 septembrie 2026')
    expect(wrapper.find('[role="img"][aria-label="Închisă"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('500 ml')
    expect(wrapper.find('input').attributes('disabled')).toBeDefined()
    expect(wrapper.find('input').element).toHaveProperty('checked', true)
    expect(wrapper.find('.shopping-list__close').exists()).toBe(false)
    expect(wrapper.find('.shopping-quick-add').exists()).toBe(false)
    expect(shopping.list.id).toBe(1)
    expect(mocks.getOpen).not.toHaveBeenCalled()
  })
  it('requires confirmation, supports cancel, closes and returns to the index with empty active state', async () => {
    const active = { ...closed, status: 'open', closed_at: null }
    mocks.getList.mockResolvedValue({ data: active })
    await useActiveShoppingListStore().selectList(2)
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    await wrapper.find('.shopping-list__close').trigger('click')
    expect(wrapper.find('dialog').attributes('open')).toBeDefined()
    expect(wrapper.find('dialog').text()).toContain('Lista va fi mutată în istoric')
    expect(mocks.closeList).not.toHaveBeenCalled()
    await wrapper
      .findAll('dialog button')
      .find((button) => button.text() === 'Anulează')!
      .trigger('click')
    expect(wrapper.find('dialog').attributes('open')).toBeUndefined()
    await wrapper.find('.shopping-list__close').trigger('click')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(mocks.closeList).toHaveBeenCalledTimes(1)
    expect(useActiveShoppingListStore().list).toBeNull()
    expect(useActiveShoppingListStore().hasItems).toBe(false)
    expect(mocks.push).toHaveBeenCalledWith({ name: 'shopping-lists' })
  })
  it('retains the list and confirmation dialog after a failed close', async () => {
    const active = { ...closed, status: 'open' }
    mocks.getList.mockResolvedValue({ data: active })
    await useActiveShoppingListStore().selectList(2)
    mocks.closeList.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    await wrapper.find('.shopping-list__close').trigger('click')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(useNotificationStore().notifications.at(-1)?.message).toContain(
      'Nu am putut închide lista',
    )
    expect(useActiveShoppingListStore().list?.id).toBe(2)
    expect(mocks.push).not.toHaveBeenCalled()
  })
  it('allows a shared recipient to check and add items but not close or manage sharing', async () => {
    const shared = {
      ...closed,
      status: 'open',
      visibility: 'shared',
      is_creator: false,
      is_shared_with_me: true,
      created_by: 1,
      creator: { id: 1, name: 'daniel', username: 'daniel', avatar: null },
    }
    mocks.getList.mockResolvedValue({ data: structuredClone(shared) })
    mocks.setItemChecked.mockResolvedValue({ data: { ...item, is_checked: false } })
    await useActiveShoppingListStore().load()
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    expect(wrapper.find('[role="img"][aria-label="Partajată cu tine"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Creată de daniel')
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Folosește lista')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.find('.shopping-list__close').exists()).toBe(false)
    expect(wrapper.find('.shopping-sharing').exists()).toBe(false)
    expect(wrapper.find('.shopping-quick-add').exists()).toBe(true)
    await wrapper
      .findAll('[role="tab"]')
      .find((tab) => tab.text().includes('Cumpărate'))!
      .trigger('click')
    await wrapper.get('input[type="checkbox"]').setValue(false)
    await flushPromises()
    expect(mocks.setItemChecked).toHaveBeenCalledWith(2, 3, false)
    mocks.addManualItem.mockResolvedValue({
      data: { ...item, id: 4, name: 'Dero', is_checked: false },
    })
    await wrapper.get('.shopping-quick-add__action').trigger('click')
    await wrapper.get('input[name="name"]').setValue('Dero')
    await wrapper.get('.shopping-quick-add form').trigger('submit')
    await flushPromises()
    expect(mocks.addManualItem).toHaveBeenCalledWith(2, {
      name: 'Dero',
      quantity: null,
      unit: null,
      shopping_category_id: null,
    })
    await wrapper
      .findAll('[role="tab"]')
      .find((tab) => tab.text().includes('De cumpărat'))!
      .trigger('click')
    expect(wrapper.text()).toContain('Dero')
  })
  it('views another open list read-only until explicitly selected without changing current context', async () => {
    const shared = { ...closed, status: 'open', is_creator: false, is_shared_with_me: true }
    mocks.getList.mockResolvedValue({ data: shared })
    const shopping = useActiveShoppingListStore()
    shopping.list = { ...closed, id: 1, status: 'open' } as ActiveShoppingList
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    await wrapper
      .findAll('[role="tab"]')
      .find((tab) => tab.text().includes('Cumpărate'))!
      .trigger('click')
    expect(wrapper.text()).toContain('Lapte')
    expect(wrapper.text()).toContain('Folosește lista')
    expect(wrapper.get('input[type="checkbox"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('.shopping-quick-add').exists()).toBe(false)
    expect(shopping.list.id).toBe(1)
    expect(mocks.getOpen).not.toHaveBeenCalled()
  })
  it('merges visibility metadata without discarding list contents', async () => {
    mocks.getList.mockResolvedValue({
      data: { ...closed, visibility: 'private', recipes: [{ id: 12, name: 'Supă' }] },
    })
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    wrapper.getComponent(ShoppingListSharing).vm.$emit('updated', { id: 2, visibility: 'shared' })
    await flushPromises()
    expect(wrapper.text()).toContain('Lapte')
    expect(wrapper.find('[role="img"][aria-label="Partajată"]').exists()).toBe(true)
    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    expect(wrapper.text()).toContain('Supă')
  })
  it.each(['private', 'shared'] as const)(
    'opens owner sharing and export from the %s list menu',
    async (visibility) => {
      mocks.getList.mockResolvedValue({ data: { ...closed, status: 'open', visibility } })
      const wrapper = mount(ShoppingListView, { attachTo: document.body })
      await flushPromises()
      const menu = wrapper.get<HTMLDetailsElement>('.shopping-list__menu')
      expect(menu.get('summary').attributes('aria-label')).toBe('Acțiuni listă')
      expect(mocks.getUsers).not.toHaveBeenCalled()
      expect(menu.text()).not.toContain('Părăsește lista')
      menu.element.open = true
      await menu.get('summary').trigger('keydown', { key: 'Escape' })
      expect(menu.element.open).toBe(false)
      menu.element.open = true
      await menu
        .findAll('button')
        .find((button) => button.text() === 'Partajare')!
        .trigger('click')
      await flushPromises()
      expect(menu.element.open).toBe(false)
      const dialog = new DOMWrapper(
        document.body.querySelector<HTMLDialogElement>('.shopping-sharing__dialog[open]')!,
      )
      expect(dialog.element.open).toBe(true)
      expect(mocks.getUsers).toHaveBeenCalledExactlyOnceWith(2)
      expect(mocks.getShareableUsers).toHaveBeenCalledTimes(1)
      await dialog.get('.shopping-sharing__done').trigger('click')
      menu.element.open = true
      await menu
        .findAll('button')
        .find((button) => button.text() === 'Export')!
        .trigger('click')
      await flushPromises()
      expect(mocks.exportText).toHaveBeenCalledExactlyOnceWith(2)
      expect(menu.element.open).toBe(false)
      expect(mocks.getList).toHaveBeenCalledExactlyOnceWith(2)
      wrapper.unmount()
    },
  )

  it('offers Leave to participants and keeps the existing membership confirmation', async () => {
    const shared = {
      ...closed,
      status: 'open',
      visibility: 'shared',
      is_creator: false,
      is_shared_with_me: true,
    }
    mocks.getList.mockResolvedValue({ data: shared })
    const wrapper = mount(ShoppingListView)
    await flushPromises()
    const menu = wrapper.get<HTMLDetailsElement>('.shopping-list__menu')
    expect(menu.text()).not.toContain('Partajare')
    expect(menu.text()).toContain('Export')
    menu.element.open = true
    await menu.get('.shopping-list__leave').trigger('click')
    expect(mocks.detachUser).not.toHaveBeenCalled()
    expect(useNotificationStore().confirmations[0]?.title).toBe('Părăsești lista?')
    useNotificationStore().resolveConfirmation(true)
    await flushPromises()
    expect(mocks.detachUser).toHaveBeenCalledExactlyOnceWith(2, 1)
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith({ name: 'shopping-lists' })
    wrapper.unmount()
  })
})
