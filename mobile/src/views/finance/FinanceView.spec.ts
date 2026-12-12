// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api'
import type { FinanceTransaction, ImportSummary } from '@/services/financeApi'
import { useNotificationStore } from '@/stores/notifications'
import FinanceView from './FinanceView.vue'

vi.mock('@/services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  ApiError: class extends Error {},
  setUnauthorizedHandler: vi.fn(),
}))

function row(overrides: Partial<FinanceTransaction> = {}): FinanceTransaction {
  return {
    uuid: 'first',
    original_tx_id: 'DEMO-ORIGINAL',
    transaction_date: '2026-12-10T00:00:00Z',
    provider: 'ing',
    tx_type: 'debit',
    amount: '75.00000000',
    currency: 'RON',
    amount_ron: '75.00',
    exchange_rate: '1',
    to: 'Furnizor',
    details: { original_type: 'Plată card' },
    ...overrides,
  }
}

async function render() {
  const view = mount(FinanceView, {
    global: { plugins: [createPinia()], stubs: { teleport: true } },
  })
  await view.get('.finance__tabs button:nth-child(2)').trigger('click')
  return view
}

describe('Finance', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 11, 12))
    vi.mocked(api.get).mockResolvedValue({ data: [], links: { next: null } })
  })

  afterEach(() => vi.useRealTimers())

  it('displays the exact original Nexo amount and currency when RON is unavailable', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: [
        row({
          provider: 'nexo',
          amount: '0.00001230',
          currency: 'BTC',
          amount_ron: null,
        }),
      ],
      links: { next: null },
    })
    const view = await render()
    await flushPromises()

    expect(view.get('.finance__amount').text()).toBe('−0,0000123 BTC')
    expect(view.get('.finance__provider').text()).toBe('Nexo')
    expect(api.get).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('lists once per visit, month change and next page, grouping rows across pages', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [row()], links: { next: '/next' } })
      .mockResolvedValueOnce({
        data: [
          row({ uuid: 'second', tx_type: 'credit', amount_ron: '25.50' }),
          row({ uuid: 'third', transaction_date: '2026-12-09T00:00:00Z', amount_ron: null }),
        ],
        links: { next: null },
      })
    const view = await render()
    await flushPromises()

    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions?start_date=2026-12-01&end_date=2026-12-31&page=1&show_fees=0',
      expect.anything(),
    )
    expect(view.text()).toContain('−75,00 RON')
    await view.get('.finance__more').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(api.get).toHaveBeenLastCalledWith(expect.stringContaining('page=2'), expect.anything())
    expect(view.findAll('.finance__group')).toHaveLength(2)
    expect(view.findAll('.finance__group')[0]?.findAll('li')).toHaveLength(2)
    expect(view.text()).toContain('+25,50 RON')
    expect(view.get('[aria-label="Sumă indisponibilă în RON"]').text()).toBe('—')

    expect(view.findAll('.finance__month')).toHaveLength(1)
    const navigator = view.get('.finance__header > .finance__month')
    expect(navigator.get('[aria-live]').text()).toContain('2026')
    await navigator.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(3)
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&page=1&show_fees=0',
      expect.anything(),
    )
    expect(view.text()).toContain('Nicio tranzacție în această lună.')
    await navigator.get('[aria-label="Luna următoare"]').trigger('click')
    expect(api.get).toHaveBeenCalledTimes(4)
    view.unmount()
  })

  it('keeps popup interactions local and refreshes once after a single multipart submission', async () => {
    let finish!: (value: ImportSummary) => void
    vi.mocked(api.post).mockReturnValue(new Promise<ImportSummary>((resolve) => (finish = resolve)))
    const view = await render()
    await flushPromises()
    const open = view.get('[aria-label="Importă extras"]')
    await open.trigger('click')
    expect(view.get('option[value="nexo"]').attributes('disabled')).toBeUndefined()
    await view.get('[aria-label="Închide"]').trigger('click')
    await open.trigger('click')
    expect(api.get).toHaveBeenCalledTimes(1)

    const input = view.get<HTMLInputElement>('input[type=file]')
    const file = new File(['header'], 'fixture.csv', { type: 'text/csv' })
    Object.defineProperty(input.element, 'files', { value: [file] })
    await input.trigger('change')
    const form = view.get('form')
    await form.trigger('submit')
    await form.trigger('submit')
    expect(view.get<HTMLButtonElement>('button[type=submit]').element.disabled).toBe(true)
    expect(api.post).toHaveBeenCalledTimes(1)
    const [path, body] = vi.mocked(api.post).mock.calls[0]!
    expect(path).toBe('/finance/import')
    expect((body as FormData).get('provider')).toBe('ing')
    const uploaded = (body as FormData).get('file') as File
    expect(uploaded.name).toBe(file.name)
    expect(await uploaded.text()).toBe('header')
    expect(api.get).toHaveBeenCalledTimes(1)

    finish({
      parsed: 4,
      imported: 3,
      duplicates: 1,
      errors: ['Invalid date.'],
      latest_imported_month: '2025-02',
    })
    await flushPromises()
    expect(view.text()).toContain('Importate: 3 · Duplicate: 1 · Erori: 1')
    expect(view.text()).toContain('Invalid date.')
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions?start_date=2025-02-01&end_date=2025-02-28&page=1&show_fees=0',
      expect.anything(),
    )
    await view.get('[aria-label="Închide"]').trigger('click')
    expect(api.get).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('shows a rejected statement without refreshing the list', async () => {
    vi.mocked(api.post).mockResolvedValue({
      parsed: 0,
      imported: 0,
      duplicates: 0,
      errors: ['Missing header.'],
      latest_imported_month: null,
    })
    const view = await render()
    await view.get('[aria-label="Importă extras"]').trigger('click')
    const input = view.get('input[type=file]')
    Object.defineProperty(input.element, 'files', { value: [new File(['bad'], 'invalid.csv')] })
    await input.trigger('change')
    await view.get('form').trigger('submit')
    await flushPromises()

    expect(view.text()).toContain('Importate: 0 · Duplicate: 0 · Erori: 1')
    expect(view.text()).toContain('Missing header.')
    expect(api.get).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('submits the selected Nexo provider and shows consolidation and conversion warnings', async () => {
    vi.mocked(api.post).mockResolvedValue({
      parsed: 2,
      imported: 2,
      duplicates: 0,
      errors: [],
      latest_imported_month: '2025-11',
      consolidated: 3,
      missing_conversions: [
        { original_tx_id: 'DEMO-CRYPTO', currency: 'BTC', transaction_date: '2025-11-08 14:00:00' },
      ],
    })
    const view = await render()
    await view.get('[aria-label="Importă extras"]').trigger('click')
    await view.get('.finance-import select').setValue('nexo')
    const input = view.get('input[type=file]')
    Object.defineProperty(input.element, 'files', { value: [new File(['fixture'], 'nexo.csv')] })
    await input.trigger('change')
    await view.get('form').trigger('submit')
    await flushPromises()

    expect(api.post).toHaveBeenCalledTimes(1)
    expect((vi.mocked(api.post).mock.calls[0]?.[1] as FormData).get('provider')).toBe('nexo')
    expect(view.text()).toContain('Înregistrări tehnice consolidate: 3')
    expect(view.text()).toContain('Fără conversie în RON: 1')
    expect(api.get).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('applies each filter with a single request while retaining the selected month', async () => {
    const view = await render()
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await view.get('[aria-label="Tipul tranzacției"]').setValue('debit')
    await view.get('.finance__filters [aria-label="Furnizor"]').setValue('nexo')
    await view.get('.finance__filters input').setValue(true)
    await flushPromises()

    expect(api.get).toHaveBeenCalledTimes(5)
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&page=1&provider=nexo&tx_type=debit&show_fees=1',
      expect.anything(),
    )
    view.unmount()
  })

  it('loads details on demand and applies edits and confirmed deletion without relisting', async () => {
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [row()], links: { next: null } })
      .mockResolvedValueOnce({
        data: row({
          details: {
            authorization_number: 'AUTH-DEMO',
            linked_transactions: [
              { original_tx_id: 'DEMO-TECHNICAL', original_type: 'Settlement' },
            ],
          },
        }),
      })
      .mockResolvedValueOnce({ categories: [], merchants: [] })
    vi.mocked(api.patch).mockResolvedValue({ data: row({ to: 'Updated supplier' }) })
    const view = await render()
    await flushPromises()

    const action = (label: string) =>
      view.findAll('.finance-dialog__menu button').find((button) => button.text() === label)!
    await view.get('.finance__row-action').trigger('click')
    expect(api.get).toHaveBeenCalledTimes(1)
    await action('Vezi detalii').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith('/finance/transactions/first', expect.anything())
    expect(view.get('.finance-transaction-details').text()).toContain('AUTH-DEMO')
    expect(view.get('.finance-transaction-details details').attributes('open')).toBeUndefined()
    await view.get('[aria-label="Închide"]').trigger('click')
    await view.get('.finance__row-action').trigger('click')
    await action('Editează').trigger('click')
    await view.get('.finance-dialog__form input').setValue('Updated supplier')
    await view.get('.finance-dialog__form').trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith('/finance/transactions/first', {
      to: 'Updated supplier',
    })
    expect(view.get('.finance__merchant').text()).toBe('Updated supplier')
    expect(api.get).toHaveBeenCalledTimes(3)
    expect(api.get).toHaveBeenLastCalledWith('/finance/catalog')

    await view.get('.finance__row-action').trigger('click')
    await action('Șterge').trigger('click')
    expect(api.delete).not.toHaveBeenCalled()
    useNotificationStore().resolveConfirmation(true)
    await flushPromises()
    expect(api.delete).toHaveBeenCalledOnce()
    expect(api.delete).toHaveBeenCalledWith('/finance/transactions/first')
    expect(view.find('.finance__row').exists()).toBe(false)
    expect(api.get).toHaveBeenCalledTimes(3)
    view.unmount()
  })

  it('loads the catalog only on first edit, suggests a category and accepts an override', async () => {
    const defaultCategory = { id: 2, name: 'Supermarket', icon: 'cart', color: '#27806A' }
    const override = { id: 3, name: 'Other', icon: 'tag', color: '#657389' }
    const merchant = { id: 4, name: 'Lidl', category_id: 2, logo_url: null }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [row()], links: { next: null } })
      .mockResolvedValueOnce({ categories: [defaultCategory, override], merchants: [merchant] })
    vi.mocked(api.patch).mockResolvedValue({
      data: row({ merchant_id: 4, category_id: 3, merchant, category: override }),
    })
    const view = await render()
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(1)
    const openEdit = async () => {
      await view.get('.finance__row-action').trigger('click')
      await view
        .findAll('.finance-dialog__menu button')
        .find((button) => button.text() === 'Editează')
        ?.trigger('click')
      await flushPromises()
    }

    await openEdit()
    expect(api.get).toHaveBeenCalledTimes(2)
    const selects = () => view.findAll<HTMLSelectElement>('.finance-dialog__form select')
    await selects()[0]!.setValue('4')
    await flushPromises()
    expect(selects()[1]!.element.value).toBe('2')
    await selects()[1]!.setValue('3')
    await view.get('.finance-dialog__form').trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith('/finance/transactions/first', {
      merchant_id: 4,
      category_id: 3,
    })
    expect(view.get('.finance__merchant').text()).toBe('Lidl')
    expect(view.get('.finance__detail').text()).toBe('Other')

    await openEdit()
    expect(api.get).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('classifies existing transactions on demand and refreshes the same listing once', async () => {
    vi.mocked(api.post).mockResolvedValue({ classified: 2, remaining: 1 })
    const view = await render()
    await flushPromises()
    await view.get('[aria-label="Opțiuni Finance"]').trigger('click')
    expect(api.post).not.toHaveBeenCalled()
    await view.get('.finance-dialog__menu button').trigger('click')
    await flushPromises()

    expect(api.post).toHaveBeenCalledTimes(1)
    expect(api.post).toHaveBeenCalledWith('/finance/transactions/classify')
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.get).mock.calls[0]?.[0]).toBe(vi.mocked(api.get).mock.calls[1]?.[0])
    view.unmount()
  })
})
