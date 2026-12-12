// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { api } from '@/services/api'
import FinanceCatalogAdminView from './FinanceCatalogAdminView.vue'

vi.mock('@/services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  ApiError: class extends Error {},
  setUnauthorizedHandler: vi.fn(),
}))

it('loads one catalog and creates categories and edits merchants in place', async () => {
  const category = { id: 2, name: 'Supermarket', icon: 'cart', color: '#27806A' }
  const merchant = {
    id: 3,
    name: 'Demo merchant',
    category_id: 2,
    aliases: ['DEMO *'],
    logo_url: null,
  }
  vi.mocked(api.get).mockResolvedValue({ categories: [category], merchants: [merchant] })
  vi.mocked(api.post)
    .mockResolvedValueOnce({
      data: { id: 4, name: 'Demo category', icon: 'tag', color: '#657389', expense_group: 'tax' },
    })
    .mockResolvedValueOnce({ data: { ...merchant, aliases: ['DEMO NEW *'] } })
  const view = mount(FinanceCatalogAdminView, {
    global: { plugins: [createPinia()], stubs: { teleport: true } },
  })
  await flushPromises()

  await view.get('.finance__header button').trigger('click')
  await view.get('.finance-dialog input').setValue('Demo category')
  await view.findAll('.finance-dialog select')[1]!.setValue('tax')
  await view.get('.finance-dialog').trigger('submit')
  await flushPromises()
  expect(api.post).toHaveBeenNthCalledWith(1, '/admin/finance/categories', {
    name: 'Demo category',
    icon: 'tag',
    color: '#657389',
    expense_group: 'tax',
  })
  expect(view.text()).toContain('Demo category')

  await view.findAll('.finance-admin__tabs button')[1]!.trigger('click')
  await view.get('.finance-admin__rows button').trigger('click')
  await view.get('.finance-dialog textarea').setValue('DEMO NEW *')
  await view.get('.finance-dialog').trigger('submit')
  await flushPromises()

  const [path, body] = vi.mocked(api.post).mock.calls[1]!
  expect(path).toBe('/admin/finance/merchants/3')
  expect((body as FormData).get('_method')).toBe('PATCH')
  expect((body as FormData).getAll('aliases[]')).toEqual(['DEMO NEW *'])
  expect(api.get).toHaveBeenCalledTimes(1)
  view.unmount()
})
