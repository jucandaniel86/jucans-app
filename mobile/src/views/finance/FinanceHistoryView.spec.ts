// @vitest-environment happy-dom
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { api } from '@/services/api'
import type { FinanceHistory } from '@/services/financeApi'
import { useAuthStore } from '@/stores/auth'
import FinanceHistoryView from './FinanceHistoryView.vue'
import FinanceView from './FinanceView.vue'

vi.mock('@/services/api', () => ({
  api: { get: vi.fn() },
  ApiError: class extends Error {},
  setUnauthorizedHandler: vi.fn(),
}))

const zeroSummary: FinanceHistory['months'][number]['summary'] = {
  income: '0.00',
  salary_income: '0.00',
  social_benefits_income: '0.00',
  other_income: '0.00',
  unclassified_income: '0.00',
  incoming_family_transfers: '0.00',
  living_expenses: '0.00',
  loan_repayments: '0.00',
  regular_loan_repayments: '0.00',
  early_loan_repayments: '0.00',
  taxes: '0.00',
  family_transfers: '0.00',
  bank_fees: '0.00',
  unclassified_expenses: '0.00',
  unclassified_refunds: '0.00',
  cash_withdrawals: '0.00',
  total_expenses: '0.00',
  total_outflow: '0.00',
  net_cash_flow: '0.00',
  total_inflows: '0.00',
  monthly_surplus: '0.00',
  saving_capacity: '0.00',
  saving_capacity_percentage: null,
}

function historyMonth(month: string, overrides: Partial<FinanceHistory['months'][number]> = {}) {
  return {
    month,
    is_incomplete: false,
    has_transactions: false,
    summary: zeroSummary,
    categories: [],
    ...overrides,
  }
}

function session() {
  const pinia = createPinia()
  useAuthStore(pinia).user = { id: 1, username: 'test', avatar: null, is_admin: false }
  return pinia
}

function renderHistory(initialMonth = '2026-12') {
  return mount(FinanceHistoryView, {
    props: { initialMonth },
    global: { plugins: [session()], stubs: { RouterLink: RouterLinkStub } },
  })
}

describe('Finance History', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 14, 12))
  })

  afterEach(() => vi.useRealTimers())

  it.each(['header', 'overflow'])('opens History from the %s using the selected month and returns to Finance', async (source) => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/finance',
          name: 'finance',
          component: FinanceView,
          props: (route) => ({ initialMonth: route.query.month }),
        },
        {
          path: '/finance/history',
          name: 'finance-history',
          component: FinanceHistoryView,
          props: (route) => ({ initialMonth: route.query.month }),
        },
      ],
    })
    vi.mocked(api.get).mockImplementation(async (path) =>
      path.startsWith('/finance/history?') ? { months: [historyMonth('2026-11')] } : null,
    )
    await router.push('/finance')
    const view = mount(RouterView, {
      global: { plugins: [session(), router], stubs: { teleport: true } },
    })
    await flushPromises()
    const historyCalls = () =>
      vi.mocked(api.get).mock.calls.filter(([path]) => path.startsWith('/finance/history?'))
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await view.get('[aria-label="Opțiuni Finance"]').trigger('click')
    expect(historyCalls()).toHaveLength(0)
    const headerLink = view.get('.finance__title a')
    const overflowLink = view.get('.finance-dialog__menu a')
    expect(view.get('.finance__title h1').text()).toBe('Finance')
    expect(headerLink.get('svg').attributes('aria-hidden')).toBe('true')
    expect(headerLink.text()).toBe('History')
    expect(overflowLink.text()).toBe('History')
    expect(headerLink.attributes('href')).toBe('/finance/history?month=2026-11')
    expect(overflowLink.attributes('href')).toBe(headerLink.attributes('href'))
    if (source === 'header') await view.get('.modal-header button').trigger('click')
    await (source === 'header' ? headerLink : overflowLink).trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('finance-history')
    expect(historyCalls()).toEqual([['/finance/history?month=2026-11', expect.anything()]])
    await view.get('[aria-label="Înapoi la Finance"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/finance?month=2026-11')
    expect(view.get('.finance__month').text()).toContain('nov.')
    expect(view.findAll('.finance__tabs button').map((item) => item.text())).toEqual([
      'Overview',
      'Transactions',
      'Statistics',
    ])
    expect(historyCalls()).toHaveLength(1)
    view.unmount()
  })

  it('renders 12 months newest first and distinguishes incomplete, empty, and zero months', async () => {
    const months = Array.from({ length: 10 }, (_, index) =>
      historyMonth(`2026-${String(index + 1).padStart(2, '0')}`),
    )
    vi.mocked(api.get).mockResolvedValueOnce({
      months: [
        ...months,
        historyMonth('2026-11', { has_transactions: true }),
        historyMonth('2026-12', {
          has_transactions: true,
          is_incomplete: true,
          summary: {
            ...zeroSummary,
            income: '200.15',
            living_expenses: '150.50',
            total_outflow: '220.30',
            early_loan_repayments: '40.00',
            monthly_surplus: '-20.15',
            saving_capacity: '19.85',
          },
        }),
      ],
    })
    const view = renderHistory()
    await flushPromises()
    await view.get('nav button:nth-child(2)').trigger('click')

    const cards = view.findAll('.finance-history__card')
    expect(cards).toHaveLength(12)
    expect(cards[0]!.get('time').attributes('datetime')).toBe('2026-12')
    expect(cards[0]!.text()).toContain('Lună incompletă')
    expect(cards[0]!.get('[data-metric="income"] dd').text()).toMatch(/200,15\s*RON/)
    expect(cards[0]!.get('[data-metric="monthly_surplus"] dd').text()).toMatch(/−20,15\s*RON/)
    expect(cards[0]!.get('[data-metric="monthly_surplus"] dd').attributes('data-tone')).toBe(
      'negative',
    )
    expect(cards[0]!.get('[data-metric="saving_capacity"] dd').attributes('data-tone')).toBe(
      'positive',
    )
    expect(cards[1]!.get('[data-metric="income"] dd').text()).toMatch(/0,00\s*RON/)
    expect(cards[1]!.text()).not.toContain('Lună incompletă')
    expect(cards.at(-1)!.get('time').attributes('datetime')).toBe('2026-01')
    expect(cards.at(-1)!.text()).toContain('Fără tranzacții înregistrate')
    expect(cards.at(-1)!.find('dl').exists()).toBe(false)
    expect(api.get).toHaveBeenCalledExactlyOnceWith(
      '/finance/history?month=2026-12',
      expect.anything(),
    )
    view.unmount()
  })

  it('aborts stale requests and reuses loaded months during the visit', async () => {
    let finish!: (data: FinanceHistory) => void
    vi.mocked(api.get)
      .mockReturnValueOnce(new Promise<FinanceHistory>((resolve) => (finish = resolve)))
      .mockResolvedValueOnce({ months: [historyMonth('2026-11')] })
      .mockResolvedValueOnce({ months: [historyMonth('2026-12')] })
    const view = renderHistory()
    expect(view.get('[role="status"]').text()).toContain('Se încarcă')
    const signal = vi.mocked(api.get).mock.calls[0]?.[1]?.signal
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    await view.get('nav button:nth-child(2)').trigger('click')
    expect(signal?.aborted).toBe(true)
    finish({ months: [historyMonth('2026-12')] })
    await flushPromises()
    expect(view.get('time').attributes('datetime')).toBe('2026-11')
    expect(view.text()).toContain('Nu există tranzacții în perioada selectată')
    expect(api.get).toHaveBeenCalledTimes(2)

    await view.get('[aria-label="Luna următoare"]').trigger('click')
    await flushPromises()
    expect(view.get('time').attributes('datetime')).toBe('2026-12')
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    expect(view.get('time').attributes('datetime')).toBe('2026-11')
    expect(api.get).toHaveBeenCalledTimes(3)

    vi.mocked(api.get).mockResolvedValueOnce({ months: [] })
    useAuthStore().sessionRevision++
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(4)
    expect(view.find('time').exists()).toBe(false)
    view.unmount()
  })

  it('uses completed calendar periods, preserves chart gaps, and keeps analytics requests local', async () => {
    const recorded = (month: string, values: Partial<typeof zeroSummary>, isIncomplete = false) =>
      historyMonth(month, {
        has_transactions: true,
        is_incomplete: isIncomplete,
        summary: { ...zeroSummary, ...values },
      })
    const months = [
      recorded('2026-02', { income: '60.00' }),
      historyMonth('2026-06'),
      recorded('2026-07', {
        income: '80.00',
        living_expenses: '60.00',
        saving_capacity: '-10.00',
        early_loan_repayments: '12.00',
      }),
      recorded('2026-08', {}),
      recorded('2026-09', {
        income: '100.10',
        living_expenses: '40.15',
        saving_capacity: '20.05',
        early_loan_repayments: '10.05',
        total_inflows: '110.00',
        total_outflow: '90.00',
      }),
      historyMonth('2026-10', { summary: { ...zeroSummary, income: '9000.00' } }),
      recorded('2026-11', {
        income: '300.30',
        living_expenses: '120.25',
        saving_capacity: '-80.15',
        early_loan_repayments: '60.00',
        total_inflows: '320.00',
        total_outflow: '420.00',
      }),
      recorded('2026-12', { income: '9900.00', saving_capacity: '9900.00' }, true),
    ]
    vi.mocked(api.get).mockResolvedValueOnce({ months })
    const view = renderHistory()
    await flushPromises()

    const analytics = () => view.get('.finance-history-analytics')
    const metric = (key: string) => analytics().get(`[data-metric="${key}"] dd`)
    const chart = (id: string) => analytics().get(`[data-chart="${id}"]`)
    expect(view.get('.finance-section-tabs [aria-pressed="true"]').text()).toBe('Analiză')
    expect(analytics().get('[aria-pressed="true"]').attributes('aria-label')).toBe('3 luni')
    expect(analytics().text()).toContain('Luni folosite la medii: 2 din 3')
    expect(metric('income').text()).toMatch(/200,20\s*RON/)
    expect(metric('living_expenses').text()).toMatch(/80,20\s*RON/)
    expect(metric('saving_capacity').text()).toMatch(/−30,05\s*RON/)
    expect(metric('saving_capacity').attributes('data-tone')).toBe('negative')
    expect(metric('early_loan_repayments').text()).toMatch(/70,05\s*RON/)

    expect(
      chart('cash-flow')
        .findAll('time')
        .map((time) => time.attributes('datetime')),
    ).toEqual(['2026-09', '2026-10', '2026-11'])
    for (const id of ['cash-flow', 'living-expenses', 'saving-capacity']) {
      const gap = chart(id).findAll('li')[1]!
      expect(gap.text()).toContain('Fără date')
      expect(gap.find('.finance-chart-track__bar').exists()).toBe(false)
    }
    expect(chart('cash-flow').findAll('li')[0]!.text()).toMatch(/110,00\s*RON.*90,00\s*RON/)
    expect(chart('saving-capacity').findAll('li')[2]!.text()).toMatch(/−80,15\s*RON/)
    expect(
      chart('saving-capacity').find('.finance-chart-track__bar[data-tone="negative"]').exists(),
    ).toBe(true)

    await view.get('[aria-label="6 luni"]').trigger('click')
    expect(analytics().text()).toContain('Luni folosite la medii: 4 din 6')
    expect(metric('income').text()).toMatch(/120,10\s*RON/)
    expect(metric('saving_capacity').text()).toMatch(/−17,53\s*RON/)
    expect(metric('early_loan_repayments').text()).toMatch(/82,05\s*RON/)
    expect(chart('living-expenses').findAll('li')[2]!.text()).toMatch(/0,00\s*RON/)

    await view.get('[aria-label="12 luni"]').trigger('click')
    expect(analytics().text()).toContain('Luni folosite la medii: 5 din 12')
    expect(chart('cash-flow').findAll('time')).toHaveLength(12)
    expect(chart('cash-flow').get('time').attributes('datetime')).toBe('2025-12')
    expect(chart('cash-flow').findAll('li')[0]!.text()).toContain('Fără date')
    await view.get('nav button:nth-child(2)').trigger('click')
    expect(view.get('.finance-history__card').text()).toContain('Lună incompletă')
    await view.get('nav button:first-child').trigger('click')
    expect(analytics().get('[aria-pressed="true"]').attributes('aria-label')).toBe('12 luni')
    expect(api.get).toHaveBeenCalledExactlyOnceWith(
      '/finance/history?month=2026-12',
      expect.anything(),
    )
    view.unmount()
  })

  it('shows an error and retries the selected month before displaying the empty state', async () => {
    vi.mocked(api.get)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ months: [] })
    const view = renderHistory('2026-11')
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain('Nu am putut încărca')
    await view.get('.finance__status button').trigger('click')
    await flushPromises()
    expect(view.text()).toContain('Nu există date disponibile în istoric')
    expect(vi.mocked(api.get).mock.calls.map(([path]) => path)).toEqual([
      '/finance/history?month=2026-11',
      '/finance/history?month=2026-11',
    ])
    view.unmount()
  })

  it('shows unavailable averages and chart gaps when no completed month has transactions', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      months: [
        historyMonth('2026-11'),
        historyMonth('2026-12', { is_incomplete: true, has_transactions: true }),
      ],
    })
    const view = renderHistory()
    await flushPromises()
    const analytics = view.get('.finance-history-analytics')
    expect(analytics.text()).toContain('Luni folosite la medii: 0 din 3')
    expect(analytics.findAll('dd').map((item) => item.text())).toEqual(['—', '—', '—', '—'])
    expect(analytics.findAll('[data-chart] .finance-history-analytics__gap')).toHaveLength(9)
    expect(analytics.find('.finance-chart-track__bar').exists()).toBe(false)
    view.unmount()
  })
})
