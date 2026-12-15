// @vitest-environment happy-dom
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { api, ApiError } from '@/services/api'
import type {
  FinanceClassificationPreview,
  FinanceRulePreviewCandidate,
  FinanceRulePreviewSelection,
  FinanceTransaction,
  ImportSummary,
} from '@/services/financeApi'
import { useNotificationStore } from '@/stores/notifications'
import FinanceView from './FinanceView.vue'

vi.mock('@/services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  ApiError: class extends Error {
    constructor(message: string, readonly status: number, readonly errors = {}) {
      super(message)
    }
  },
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

async function render(router?: Router) {
  const view = mount(FinanceView, {
    global: {
      plugins: router ? [createPinia(), router] : [createPinia()],
      stubs: { teleport: true, RouterLink: router ? false : RouterLinkStub },
    },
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

  it('calculates the Simulator objective and keeps the draft after closing without making requests', async () => {
    const view = await render()
    await flushPromises()
    const actions = view.get('.finance__header-actions')
    expect(actions.findAll('button').map((button) => button.attributes('aria-label'))).toEqual([
      'Simulator',
      'Importă extras',
      'Opțiuni Finance',
    ])
    await actions.get('[aria-label="Simulator"]').trigger('click')
    expect(view.get('[role="dialog"][aria-label="Simulator"] .modal-header h2').text()).toBe(
      'Simulator',
    )
    const form = () => view.get('.finance-simulator')
    expect(form().get('h3').text()).toBe('Obiectiv financiar')
    const name = () => form().get<HTMLInputElement>('input[inputmode="text"]')
    const amount = () => form().get<HTMLInputElement>('input[inputmode="decimal"]')
    const duration = () => form().get<HTMLInputElement>('input[inputmode="numeric"]')
    const startMonth = () => form().get<HTMLInputElement>('input[type="month"]')
    const monthly = () => form().get('output').text()
    expect(duration().element.value).toBe('6')
    expect(startMonth().element.value).toBe('2027-01')
    expect(form().get('button[aria-pressed="true"]').text()).toBe('RON')
    expect(monthly()).toBe('—')

    await name().setValue('Vacanță')
    await amount().setValue('100,00')
    expect(monthly()).toMatch(/16,67\s*RON/)
    await duration().setValue('2.5')
    expect(duration().attributes('aria-invalid')).toBe('true')
    expect(monthly()).toBe('—')
    await duration().setValue('0')
    expect(monthly()).toBe('—')
    await duration().setValue('3')
    await amount().setValue('-10')
    expect(amount().attributes('aria-invalid')).toBe('true')
    expect(monthly()).toBe('—')
    await amount().setValue('')
    expect(amount().attributes('aria-invalid')).toBe('false')
    await amount().setValue('100,00')
    await form().get('button[aria-pressed="false"]').trigger('click')
    expect(monthly()).toMatch(/33,33\s*(EUR|€)/)
    await startMonth().setValue('2027-03')
    await view.get('.modal-close').trigger('click')
    expect(view.find('.finance-simulator').exists()).toBe(false)
    await actions.get('[aria-label="Simulator"]').trigger('click')
    expect(name().element.value).toBe('Vacanță')
    expect(amount().element.value).toBe('100,00')
    expect(duration().element.value).toBe('3')
    expect(startMonth().element.value).toBe('2027-03')
    expect(form().get('button[aria-pressed="true"]').text()).toBe('EUR')
    expect(monthly()).toMatch(/33,33\s*(EUR|€)/)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(view.find('.finance-simulator').exists()).toBe(false)
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalled()
    view.unmount()
  })

  it('loads shopping suggestions lazily and links, replaces and unlinks without refreshing Finance', async () => {
    const first = { id: 8, name: 'Cumpărături săptămânale', closed_at: '2026-12-10T12:00:00Z' }
    const second = { id: 21, name: 'Lista veche', closed_at: '2026-11-01T12:00:00Z' }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [row()], links: { next: null } })
      .mockResolvedValueOnce({ data: row({ shopping_list: null }) })
      .mockResolvedValueOnce({ data: [first], links: { next: '/page-2' } })
      .mockResolvedValueOnce({ data: [second], links: { next: null } })
    let finish!: (value: { data: FinanceTransaction }) => void
    vi.mocked(api.patch)
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce({ data: row({ shopping_list: second, shopping_list_id: second.id }) })
      .mockResolvedValueOnce({ data: row({ shopping_list: null, shopping_list_id: null }) })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/finance', component: { template: '<div />' } },
        { path: '/finance/history', name: 'finance-history', component: { template: '<div />' } },
        {
          path: '/shopping-lists/:id',
          name: 'shopping-list-detail',
          component: { template: '<div />' },
        },
      ],
    })
    await router.push('/finance')
    const view = await render(router)
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:first-child').trigger('click')
    await flushPromises()
    const section = () => view.get('.finance-shopping-link')
    const action = (label: string) =>
      section()
        .findAll('button')
        .find((button) => button.text() === label)!
    expect(api.get).toHaveBeenCalledTimes(2)

    await action('Asociază listă de cumpărături').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions/first/shopping-list-suggestions?page=1',
      expect.anything(),
    )
    expect(section().text()).toContain('10 decembrie 2026')
    await action('Încarcă mai multe').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions/first/shopping-list-suggestions?page=2',
      expect.anything(),
    )
    const associate = section().get('[aria-label="Asociază lista Cumpărături săptămânale"]')
    await associate.trigger('click')
    expect(associate.attributes('disabled')).toBeDefined()
    await associate.trigger('click')
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', {
      shopping_list_id: 8,
    })
    finish({ data: row({ shopping_list: first, shopping_list_id: first.id }) })
    await flushPromises()
    expect(section().get('a').attributes('href')).toBe('/shopping-lists/8')
    expect(section().find('.finance-shopping-link__picker').exists()).toBe(false)

    await action('Schimbă lista').trigger('click')
    await section().get('[aria-label="Asociază lista Lista veche"]').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenLastCalledWith('/finance/transactions/first', {
      shopping_list_id: 21,
    })
    expect(section().get('a').attributes('href')).toBe('/shopping-lists/21')
    await action('Elimină asocierea').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenLastCalledWith('/finance/transactions/first', {
      shopping_list_id: null,
    })
    expect(action('Asociază listă de cumpărături').exists()).toBe(true)
    expect(api.patch).toHaveBeenCalledTimes(3)
    expect(api.get).toHaveBeenCalledTimes(4)
    view.unmount()
  })

  it('shows picker loading, retry and save errors without losing local state', async () => {
    let fail!: (error: Error) => void
    const list = { id: 10, name: 'Lista pentru test', closed_at: null }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [row()], links: { next: null } })
      .mockResolvedValueOnce({ data: row() })
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockResolvedValueOnce({ data: [list], links: { next: null } })
    vi.mocked(api.patch).mockRejectedValueOnce(new Error('Unavailable'))
    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:first-child').trigger('click')
    await flushPromises()
    const section = view.get('.finance-shopping-link')
    await section.get('button').trigger('click')
    expect(section.get('[role="status"]').text()).toContain('Se încarcă listele')
    fail(new Error('Unavailable'))
    await flushPromises()
    expect(section.get('[role="alert"]').text()).toContain('Nu am putut încărca')
    await section.get('.finance-shopping-link__actions button:first-child').trigger('click')
    await flushPromises()
    expect(section.text()).toContain('Dată de închidere indisponibilă')
    await section.get('[aria-label="Asociază lista Lista pentru test"]').trigger('click')
    await flushPromises()
    expect(section.get('[role="alert"]').text()).toContain('Nu am putut asocia lista')
    expect(section.find('.finance-shopping-link__picker').exists()).toBe(true)
    view.unmount()
  })

  it.each(['credit', 'debit'] as const)(
    'limits the shopping list picker to debits and handles no suggestions (%s)',
    async (tx_type) => {
      const transaction = row({ tx_type })
      vi.mocked(api.get)
        .mockResolvedValueOnce({ data: [transaction], links: { next: null } })
        .mockResolvedValueOnce({ data: transaction })
      const view = await render()
      await flushPromises()
      await view.get('.finance__row-action').trigger('click')
      await view.get('.finance-dialog__menu button:first-child').trigger('click')
      await flushPromises()
      const section = view.find('.finance-shopping-link')
      expect(section.exists()).toBe(tx_type === 'debit')
      expect(api.get).toHaveBeenCalledTimes(2)
      if (tx_type === 'debit') {
        await section.get('button').trigger('click')
        await flushPromises()
        expect(section.text()).toContain('Nu există liste închise disponibile.')
        expect(api.get).toHaveBeenCalledTimes(3)
      }
      view.unmount()
    },
  )

  it('assigns the Cash Withdrawals category through the existing transaction editor', async () => {
    const withdrawal = row({ details: { direction: 'outgoing', original_type: 'Retragere numerar' } })
    const category = { id: 21, name: 'Cash Withdrawals', icon: 'tag', color: '#657389' }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [withdrawal], links: { next: null } })
      .mockResolvedValueOnce({ categories: [category], merchants: [] })
    vi.mocked(api.patch).mockResolvedValueOnce({
      data: { ...withdrawal, category_id: category.id, category },
    })

    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    await view.get('.finance-dialog__catalog').trigger('click')
    await flushPromises()
    const form = () => view.get('.finance-dialog__form')
    await form().findAll('select')[1]!.setValue(String(category.id))
    await form().trigger('submit')
    await flushPromises()

    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', {
      category_id: category.id,
    })
    expect(view.get('.finance__detail').text()).toContain('Cash Withdrawals')
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(api.post).not.toHaveBeenCalled()
    view.unmount()
  })

  it('classifies a card credit as a refund with an expense category and merchant', async () => {
    const credit = row({ tx_type: 'credit', details: { direction: 'incoming', original_type: 'Incasare via card' } })
    const category = { id: 2, name: 'Supermarket', icon: 'cart', color: '#27806A' }
    const merchant = { id: 4, name: 'Market', category_id: category.id, logo_url: null }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [credit], links: { next: null } })
      .mockResolvedValueOnce({ categories: [category], merchants: [merchant] })
    vi.mocked(api.patch).mockResolvedValueOnce({
      data: { ...credit, tx_type: 'refund', category_id: category.id, merchant_id: merchant.id, category, merchant },
    })
    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    await view.get('.finance-dialog__catalog').trigger('click')
    await flushPromises()
    const form = () => view.get('.finance-dialog__form')
    await form().findAll('select')[2]!.setValue('refund')
    await form().findAll('select')[0]!.setValue(String(merchant.id))
    expect(form().findAll<HTMLSelectElement>('select')[1]!.element.value).toBe(String(category.id))
    await form().trigger('submit')
    await flushPromises()

    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', {
      tx_type: 'refund', merchant_id: merchant.id, category_id: category.id,
    })
    expect(view.get('.finance__row').attributes('data-type')).toBe('refund')
    expect(view.get('.finance__amount').text()).toBe('+75,00 RON')
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(api.post).not.toHaveBeenCalled()
    view.unmount()
  })

  it('uses the existing editor to set a BTC deposit as salary with a manual RON amount', async () => {
    const deposit = row({
      provider: 'nexo',
      tx_type: 'transfer',
      currency: 'BTC',
      amount: '0.03812345',
      amount_ron: null,
    })
    const salary = { id: 8, name: 'Salary', icon: 'bag', color: '#27806A', is_income: true }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [deposit], links: { next: null } })
      .mockResolvedValueOnce({ categories: [salary], merchants: [] })
    vi.mocked(api.patch).mockResolvedValueOnce({
      data: {
        ...deposit,
        tx_type: 'credit',
        category_id: salary.id,
        category: salary,
        amount_ron: '13420.55',
      },
    })
    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    await view.get('.finance-dialog__catalog').trigger('click')
    await flushPromises()

    const form = () => view.get('.finance-dialog__form')
    const category = () => form().findAll('select')[1]!
    expect(category().find('option[value="8"]').exists()).toBe(false)
    await form().findAll('select')[2]!.setValue('credit')
    expect(category().get('optgroup').text()).toContain('Salary')
    await category().setValue('8')
    await form().get('input[inputmode="decimal"]').setValue('13420,55')
    await form().trigger('submit')
    await flushPromises()

    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', {
      tx_type: 'credit',
      category_id: 8,
      amount_ron: '13420.55',
    })
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(view.get('.finance__amount').text()).toMatch(/\+13[.\s]420,55 RON/)
    view.unmount()
  })

  it.each(['family', 'internal'] as const)('classifies an incoming ING row as %s in the existing editor', async (kind) => {
    const family = { id: 8, name: 'Family Transfers', icon: 'heart', color: '#356095', expense_group: 'family' }
    const incoming = row({ tx_type: 'credit', details: { original_type: 'Incasare', direction: 'incoming' } })
    const edit = kind === 'family' ? { category_id: family.id } : { tx_type: 'transfer' }
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [incoming], links: { next: null } })
      .mockResolvedValueOnce({ categories: [family], merchants: [] })
    vi.mocked(api.patch).mockResolvedValueOnce({ data: { ...incoming, ...edit } })
    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    await view.get('.finance-dialog__catalog').trigger('click')
    await flushPromises()

    const form = () => view.get('.finance-dialog__form')
    const category = () => form().findAll('select')[1]!
    if (kind === 'family') {
      await category().setValue(String(family.id))
    } else {
      const type = form().findAll('select')[2]!
      expect(type.get('option[value="transfer"]').text()).toBe('Transfer între conturile proprii')
      await type.setValue('transfer')
      expect(category().find('option[value="8"]').exists()).toBe(false)
    }

    await form().trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', edit)
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(view.get('.finance__amount').text()).toBe('+75,00 RON')
    view.unmount()
  })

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
    expect(view.get('.finance-dialog__rules input').attributes('disabled')).toBeDefined()
    await view.get('.finance-dialog__form input').setValue('Updated supplier')
    await view.get('.finance-dialog__form').trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith('/finance/transactions/first', {
      to: 'Updated supplier',
    })
    expect(view.get('.finance__merchant').text()).toBe('Updated supplier')
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(api.post).not.toHaveBeenCalled()

    await view.get('.finance__row-action').trigger('click')
    await action('Șterge').trigger('click')
    expect(api.delete).not.toHaveBeenCalled()
    useNotificationStore().resolveConfirmation(true)
    await flushPromises()
    expect(api.delete).toHaveBeenCalledOnce()
    expect(api.delete).toHaveBeenCalledWith('/finance/transactions/first')
    expect(view.find('.finance__row').exists()).toBe(false)
    expect(api.get).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('loads the catalog only on request, suggests a category and accepts an override', async () => {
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
    expect(api.get).toHaveBeenCalledTimes(1)
    await view.get('.finance-dialog__catalog').trigger('click')
    await flushPromises()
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

  it('creates an opt-in rule from the original counterparty after saving the edit', async () => {
    const incoming = row({ tx_type: 'credit', details: { sender: 'Client Inițial', direction: 'incoming' } })
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [incoming], links: { next: null } })
      .mockResolvedValueOnce({ data: [], last_page: 1 })
    vi.mocked(api.patch).mockResolvedValueOnce({
      data: { ...incoming, tx_type: 'transfer', to: 'Nume editat' },
    })
    vi.mocked(api.post).mockResolvedValueOnce({ data: { id: 1 } })
    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    const form = () => view.get('.finance-dialog__form')
    const checkbox = () => form().get<HTMLInputElement>('.finance-dialog__rules input')
    expect(checkbox().element.checked).toBe(false)
    expect(form().text()).not.toContain('Aplică și tranzacțiilor istorice')
    await checkbox().setValue(true)
    expect(form().findAll<HTMLInputElement>('.finance-dialog__rules input')[1]?.element.checked).toBe(false)
    await form().get('input[maxlength="255"]').setValue('Nume editat')
    await form().get('select').setValue('transfer')
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalled()

    await form().trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', {
      to: 'Nume editat', tx_type: 'transfer', category_id: null,
    })
    expect(api.get).toHaveBeenLastCalledWith('/finance/classification-rules?page=1', expect.anything())
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/finance/classification-rules', {
      provider: 'ing', direction: 'incoming', counterparty: 'Client Inițial', tx_type: 'transfer',
      category_id: null,
    }, expect.anything())
    expect(vi.mocked(api.patch).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(api.post).mock.invocationCallOrder[0]!)
    expect(view.find('.finance-rule-preview').exists()).toBe(false)
    view.unmount()
  })

  it.each([false, true])('avoids creating an existing rule even on a later page (conflict: %s)', async (conflict) => {
    const outgoing = row({ details: { recipient: 'Client Test', direction: 'outgoing' } })
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [outgoing], links: { next: null } })
      .mockResolvedValueOnce({ data: [], last_page: 2 })
      .mockResolvedValueOnce({
        last_page: 2,
        data: [{
          provider: 'ing', direction: 'outgoing', counterparty: 'client test',
          tx_type: conflict ? 'transfer' : 'debit', category_id: null,
        }],
      })
    vi.mocked(api.patch).mockResolvedValueOnce({ data: outgoing })
    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    await view.get('.finance-dialog__rules input').setValue(true)
    await view.get('.finance-dialog__form').trigger('submit')
    await flushPromises()

    expect(api.patch).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalled()
    expect(api.get).toHaveBeenLastCalledWith('/finance/classification-rules?page=2', expect.anything())
    if (conflict) expect(view.get('.finance-dialog__form [role="alert"]').text()).toContain('altă clasificare')
    else expect(view.find('.finance-dialog__form').exists()).toBe(false)
    view.unmount()
  })

  it('retries an incoming ING own-account rule with the original sender and no recipient, merchant or category', async () => {
    const incoming = row({
      to: null,
      tx_type: 'credit',
      merchant_id: null,
      category_id: null,
      details: { direction: 'incoming', sender: 'Expeditor Test' },
    })
    vi.mocked(api.get)
      .mockResolvedValueOnce({ data: [incoming], links: { next: null } })
      .mockResolvedValue({ data: [], last_page: 1 })
    vi.mocked(api.patch).mockResolvedValueOnce({
      data: { ...incoming, tx_type: 'transfer', details: null },
    })
    vi.mocked(api.post)
      .mockRejectedValueOnce(new ApiError('Validation failed', 422, {
        counterparty: ['Enter a counterparty name or full phone number.'],
      }))
      .mockResolvedValueOnce({ data: { id: 1 } })
      .mockResolvedValueOnce({
        matched: 0, updated: 0, conflicts: 0, legacy_needs_review: 0,
        totals: [], selected_amounts: [], groups: [], preview_token: 'preview-test',
        candidates: { rule_id: null, page: 1, per_page: 25, total: 0, data: [] },
      })

    const view = await render()
    await flushPromises()
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    const form = () => view.get('.finance-dialog__form')
    await form().get('select').setValue('transfer')
    await form().get('.finance-dialog__rules input').setValue(true)
    await form().findAll('.finance-dialog__rules input')[1]!.setValue(true)
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalled()

    const payload = {
      provider: 'ing', direction: 'incoming', counterparty: 'Expeditor Test', tx_type: 'transfer',
      category_id: null,
    }
    await form().trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/finance/transactions/first', {
      tx_type: 'transfer', category_id: null,
    })
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/finance/classification-rules', payload, expect.anything())
    expect(form().get('[role="alert"]').text()).toContain('Enter a counterparty name or full phone number.')
    expect(form().get('.finance-dialog__rules input').attributes('disabled')).toBeUndefined()

    await form().trigger('submit')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledTimes(1)
    expect(api.post).toHaveBeenNthCalledWith(2, '/finance/classification-rules', payload, expect.anything())
    expect(api.post).toHaveBeenNthCalledWith(3, '/finance/classification-rules/retroactive', {
      selection: { rule_ids: [], include_uuids: [], exclude_uuids: [] }, page: 1,
    }, expect.anything())
    expect(view.get('.finance-rule-preview').text()).toContain('Tranzacții selectate: 0')
    view.unmount()
  })

  it('reviews paginated rule groups with page and group selection, then confirms and refreshes once', async () => {
    const incoming = row({ tx_type: 'credit', details: { sender: 'Client Test', direction: 'incoming' } })
    const currentList = { data: [incoming], links: { next: null } }
    const proposed = { tx_type: 'transfer', category_id: null, category_name: null } as const
    const candidates: FinanceRulePreviewCandidate[] = ['prima', 'a doua', 'a treia'].map((uuid) => ({
      uuid, transaction_date: incoming.transaction_date, counterparty: `Client Test · ${uuid}`,
      provider: 'ing', direction: 'incoming', currency: 'RON', amount: '75.00000000',
      current: { ...proposed, tx_type: 'credit' }, proposed, legacy: true, selected: false,
    }))
    const other = { ...candidates[0]!, uuid: 'alta', counterparty: 'Alt client', provider: 'nexo', currency: 'EUR' } as const
    const blankSelection = { rule_ids: [], include_uuids: [], exclude_uuids: [] }
    let applyAttempts = 0
    vi.mocked(api.get)
      .mockResolvedValueOnce(currentList)
      .mockResolvedValueOnce({ data: [], last_page: 1 })
      .mockResolvedValueOnce(currentList)
    vi.mocked(api.patch).mockResolvedValueOnce({ data: incoming })
    vi.mocked(api.post).mockImplementation(async (path, body) => {
      if (path === '/finance/classification-rules') return { data: { id: 1 } }
      const { selection, page, rule_id = 1, dry_run } = body as {
        selection: FinanceRulePreviewSelection; page: number; rule_id?: number; dry_run?: boolean
      }
      if (dry_run === false) {
        if (++applyAttempts === 1) throw new ApiError('Preview changed', 409)
        return { updated: 2 }
      }

      const selected = (id: number, uuid: string) => !selection.exclude_uuids.includes(uuid)
        && (selection.rule_ids.includes(id) || selection.include_uuids.includes(uuid))
      const results = candidates.filter(({ uuid }) => selected(1, uuid))
      const matched = results.length + Number(selected(2, other.uuid))
      const rows = rule_id === 1 ? candidates : [other]
      const total = {
        provider: 'ing', direction: 'incoming', tx_type: 'transfer', category_id: null,
        count: 3, currency: 'RON', amount: '225.00000000', amount_ron: '225.00', missing_amount_ron: 0,
      } as const
      return {
        matched, updated: 0, conflicts: 1, legacy_needs_review: 4 - matched,
        preview_token: applyAttempts ? 'fresh-preview' : 'reviewed-preview',
        totals: [],
        selected_amounts: matched ? [{ currency: 'RON', amount: String(matched * 75) }] : [],
        groups: [
          { id: 1, provider: 'ing', direction: 'incoming', counterparty: 'client test',
            proposed, count: 3, selected_count: results.length, totals: [total] },
          { id: 2, provider: 'nexo', direction: 'incoming', counterparty: 'alt client',
            proposed, count: 1, selected_count: Number(selected(2, other.uuid)),
            totals: [{ ...total, provider: 'nexo', count: 1, currency: 'EUR', amount: '75', amount_ron: null }] },
        ],
        candidates: { rule_id, page, per_page: 2, total: rows.length,
          data: rows.slice((page - 1) * 2, page * 2).map((item) => ({
            ...item, selected: selected(rule_id, item.uuid),
          })) },
      } satisfies FinanceClassificationPreview
    })

    const view = await render()
    await flushPromises()
    const modal = () => view.get('.finance-rule-preview')
    const button = (label: string) => modal().findAll('button').find((item) => item.text() === label)!
    await view.get('.finance__row-action').trigger('click')
    await view.get('.finance-dialog__menu button:nth-child(2)').trigger('click')
    await view.get('.finance-dialog__rules input').setValue(true)
    await view.findAll('.finance-dialog__rules input')[1]!.setValue(true)
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalled()
    await view.get('.finance-dialog__form').trigger('submit')
    await flushPromises()

    expect(modal().text()).toContain('Client Test · prima')
    expect(modal().text()).toContain('225,00 RON')
    expect(modal().text()).toContain('cauza conflictelor: 1')
    expect(api.post).toHaveBeenLastCalledWith('/finance/classification-rules/retroactive', {
      selection: blankSelection, page: 1,
    }, expect.anything())
    await modal().findAll('input')[0]!.setValue(true)
    expect(modal().text()).toContain('Tranzacții selectate: 1')
    await button('Selectează pagina').trigger('click')
    expect(modal().text()).toContain('Tranzacții selectate: 2')
    expect(api.post).toHaveBeenCalledTimes(2)
    await button('Pagina următoare').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenLastCalledWith('/finance/classification-rules/retroactive', {
      selection: { ...blankSelection, include_uuids: ['prima', 'a doua'] }, page: 2, rule_id: 1,
    }, expect.anything())
    expect(modal().get<HTMLInputElement>('input').element.checked).toBe(false)
    await button('Deselectează toate pentru regulă').trigger('click')
    expect(modal().text()).toContain('Tranzacții selectate: 0')
    await button('Selectează toate pentru regulă').trigger('click')
    expect(modal().text()).toContain('Tranzacții selectate: 3')
    await button('Deselectează pagina').trigger('click')
    const chosen = { ...blankSelection, rule_ids: [1], exclude_uuids: ['a treia'] }
    expect(modal().get<HTMLInputElement>('input').element.checked).toBe(false)
    expect(button('Aplică tranzacțiilor istorice')).toBeUndefined()
    await modal().get('select').setValue('2')
    await flushPromises()
    expect(api.post).toHaveBeenLastCalledWith('/finance/classification-rules/retroactive', {
      selection: chosen, page: 1, rule_id: 2,
    }, expect.anything())
    expect(modal().text()).toContain('Alt client')
    expect(modal().get<HTMLInputElement>('input').element.checked).toBe(false)
    await modal().get('select').setValue('1')
    await flushPromises()
    expect(modal().findAll<HTMLInputElement>('input').every((input) => input.element.checked)).toBe(true)
    expect(modal().text()).toContain('Total selectat: 150,00 RON')
    expect(api.get).toHaveBeenCalledTimes(2)

    await button('Aplică tranzacțiilor istorice').trigger('click')
    const confirmation = () => modal().get('[aria-label="Confirmă aplicarea regulilor"]')
    expect(confirmation().text()).toContain('150,00 RON')
    expect(modal().text()).not.toContain('Se aplică…')
    expect(applyAttempts).toBe(0)
    await button('Anulează').trigger('click')
    await flushPromises()
    expect(applyAttempts).toBe(0)
    await button('Aplică tranzacțiilor istorice').trigger('click')
    expect(confirmation().text()).toContain('150,00 RON')
    await button('Confirmă aplicarea').trigger('click')
    await flushPromises()
    expect(modal().get('[role="alert"]').text()).toContain('nu mai este valabilă')
    expect(button('Aplică tranzacțiilor istorice')).toBeUndefined()
    await button('Actualizează previzualizarea').trigger('click')
    await flushPromises()
    await button('Aplică tranzacțiilor istorice').trigger('click')
    await button('Confirmă aplicarea').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenLastCalledWith('/finance/classification-rules/retroactive', {
      dry_run: false, preview_token: 'fresh-preview', selection: chosen,
    })
    expect(view.find('.finance-rule-preview').exists()).toBe(false)
    expect(vi.mocked(api.get).mock.calls.filter(([path]) => path.startsWith('/finance/transactions?'))).toHaveLength(2)
    view.unmount()
  })

  it('applies active rules from the overflow menu without editing a transaction', async () => {
    const proposed = { tx_type: 'transfer', category_id: null, category_name: null } as const
    const total = {
      provider: 'ing', direction: 'incoming', tx_type: 'transfer', category_id: null,
      currency: 'RON', count: 1, amount: '75.00000000', amount_ron: '75.00', missing_amount_ron: 0,
    } as const
    const preview: FinanceClassificationPreview = {
      matched: 0, updated: 0, conflicts: 0, legacy_needs_review: 0, preview_token: 'initial',
      selected_amounts: [], totals: [],
      groups: [{
        id: 8, provider: 'ing', direction: 'incoming', counterparty: 'client test',
        proposed, count: 1, selected_count: 0, totals: [total],
      }],
      candidates: { rule_id: 8, page: 1, per_page: 25, total: 1, data: [] },
    }
    let finishApply!: (result: { updated: number }) => void
    vi.mocked(api.post)
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({
        ...preview, matched: 1, preview_token: 'selected',
        selected_amounts: [{ currency: 'RON', amount: '75.00' }],
        groups: [{ ...preview.groups[0]!, selected_count: 1 }],
      })
      .mockReturnValueOnce(new Promise((resolve) => (finishApply = resolve)))

    const view = await render()
    await flushPromises()
    const overflow = view.get('[aria-label="Opțiuni Finance"]')
    await overflow.trigger('click')
    const menu = view.get('.finance-dialog__menu')
    expect(menu.text()).toContain('Clasifică tranzacțiile')
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalled()
    await menu.findAll('button').find((button) => button.text() === 'Aplică regulile de clasificare')!.trigger('click')
    await flushPromises()

    const modal = () => view.get('.finance-rule-preview')
    const button = (label: string) => modal().findAll('button').find((item) => item.text() === label)!
    const selection = { rule_ids: [], include_uuids: [], exclude_uuids: [] }
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/finance/classification-rules/retroactive', {
      selection, page: 1,
    }, expect.anything())
    await button('Selectează toate pentru regulă').trigger('click')
    await button('Actualizează previzualizarea').trigger('click')
    await flushPromises()
    expect(modal().text()).toContain('Total selectat: 75,00 RON')
    await button('Aplică tranzacțiilor istorice').trigger('click')
    expect(api.post).toHaveBeenCalledTimes(2)
    expect(modal().get('[aria-label="Confirmă aplicarea regulilor"]').text()).toContain('75,00 RON')
    await button('Confirmă aplicarea').trigger('click')
    expect(button('Se aplică…').attributes('disabled')).toBeDefined()
    finishApply({ updated: 1 })
    await flushPromises()

    expect(api.post).toHaveBeenCalledTimes(3)
    expect(api.post).toHaveBeenLastCalledWith('/finance/classification-rules/retroactive', {
      dry_run: false, preview_token: 'selected', selection: { ...selection, rule_ids: [8] },
    })
    expect(api.patch).not.toHaveBeenCalled()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.get).mock.calls[0]?.[0]).toBe(vi.mocked(api.get).mock.calls[1]?.[0])
    expect(view.find('.finance-rule-preview').exists()).toBe(false)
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
