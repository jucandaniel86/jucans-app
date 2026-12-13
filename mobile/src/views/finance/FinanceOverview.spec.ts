// @vitest-environment happy-dom
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api'
import type { FinanceStatistics } from '@/services/financeApi'
import { useAuthStore } from '@/stores/auth'
import { useFinanceStatisticsStore } from '@/stores/financeStatistics'
import FinanceView from './FinanceView.vue'
import { categoryIcons } from './categoryIcons'

vi.mock('@/services/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  ApiError: class extends Error {},
  setUnauthorizedHandler: vi.fn(),
}))

const response: FinanceStatistics = {
  summary: {
    income: '2000.00',
    salary_income: '0.00',
    social_benefits_income: '0.00',
    other_income: '0.00',
    unclassified_income: '2000.00',
    living_expenses: '150.50',
    loan_repayments: '200.00',
    regular_loan_repayments: '200.00',
    early_loan_repayments: '0.00',
    taxes: '30.00',
    family_transfers: '20.00',
    incoming_family_transfers: '0.00',
    bank_fees: '2.00',
    unclassified_expenses: '5.00',
    unclassified_refunds: '0.00',
    total_expenses: '387.50',
    total_outflow: '407.50',
    net_cash_flow: '1592.50',
    total_inflows: '2000.00',
    monthly_surplus: '1592.50',
    saving_capacity: '1592.50',
    saving_capacity_percentage: '79.63',
  },
  previous_month: {} as FinanceStatistics['previous_month'],
  merchants: [],
  monthly_trend: [],
  categories: [
    {
      id: 2,
      name: 'Supermarket',
      icon: 'cart',
      color: '#27806A',
      expense_group: 'living',
      amount_ron: '100.00',
      percentage_within_group: '66.45',
      previous_month_amount_ron: '80.00',
      percentage_change: '25.00',
    },
    {
      id: 3,
      name: 'Transport',
      icon: 'car',
      color: '#356095',
      expense_group: 'living',
      amount_ron: '50.50',
      percentage_within_group: '33.55',
      previous_month_amount_ron: '0.00',
      percentage_change: null,
    },
    {
      id: 4,
      name: 'Taxe',
      icon: 'tag',
      color: '#658765',
      expense_group: 'tax',
      amount_ron: '30.00',
      percentage_within_group: '100.00',
      previous_month_amount_ron: '0.00',
      percentage_change: null,
    },
  ],
  data_quality: {
    unclassified_debits: { transaction_count: 2, amount_ron: '5.00' },
    missing_amount_ron: [{ tx_type: 'debit', currency: 'BTC', transaction_count: 1 }],
    transactions_by_provider: { ing: 8, nexo: 1 },
  },
}

function session() {
  const pinia = createPinia()
  useAuthStore(pinia).user = { id: 1, username: 'test', avatar: null, is_admin: false }
  return pinia
}

function render(pinia = session()) {
  return mount(FinanceView, { global: { plugins: [pinia], stubs: { teleport: true, RouterLink: RouterLinkStub } } })
}

const list = { data: [], links: { next: null } }

describe('Finance Overview', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 12, 12))
    vi.mocked(api.get).mockImplementation(async (path) =>
      path.startsWith('/finance/statistics?') ? response : list,
    )
  })

  afterEach(() => vi.useRealTimers())

  it('scrolls between mounted Overview sections and tracks manual scrolling below the app header', async () => {
    const page = document.createElement('div')
    page.className = 'app-layout__page'
    const header = document.createElement('header')
    header.className = 'app-header'
    page.append(header)
    document.body.append(page)
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 74))
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const removeListener = vi.spyOn(window, 'removeEventListener')
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      observe = observe
      disconnect = disconnect
    })
    const view = mount(FinanceView, {
      attachTo: page,
      global: { plugins: [session()], stubs: { teleport: true, RouterLink: RouterLinkStub } },
    })

    try {
      await flushPromises()
      const nav = view.get<HTMLElement>('.finance-overview__section-nav')
      const summary = view.get<HTMLElement>('#finance-overview-summary').element
      const living = view.get<HTMLElement>('#finance-overview-living').element
      vi.spyOn(nav.element, 'offsetHeight', 'get').mockReturnValue(44)
      vi.spyOn(summary, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 183, 366, 400))
      const livingBounds = vi.spyOn(living, 'getBoundingClientRect')
        .mockReturnValue(new DOMRect(0, 600, 366, 500))
      const [financialButton, livingButton] = nav.findAll('button')
      expect(nav.element.style.top).toBe('74px')
      expect(observe).toHaveBeenCalledWith(header)
      window.dispatchEvent(new Event('scroll'))
      await flushPromises()
      expect(financialButton!.attributes('aria-current')).toBe('location')

      await livingButton!.trigger('click')
      expect(scroll).toHaveBeenLastCalledWith({ top: 474, behavior: 'smooth' })
      livingBounds.mockReturnValue(new DOMRect(0, 125, 366, 500))
      window.dispatchEvent(new Event('scroll'))
      await flushPromises()
      expect(livingButton!.attributes('aria-current')).toBe('location')
      expect(scroll).toHaveBeenCalledTimes(1)

      await financialButton!.trigger('click')
      expect(scroll).toHaveBeenLastCalledWith({ top: 57, behavior: 'smooth' })
      livingBounds.mockReturnValue(new DOMRect(0, 400, 366, 500))
      window.dispatchEvent(new Event('scroll'))
      await flushPromises()
      expect(financialButton!.attributes('aria-current')).toBe('location')
      expect(scroll).toHaveBeenCalledTimes(2)
      expect(view.get('#finance-overview-summary').element).toBe(summary)
      expect(view.get('#finance-overview-living').element).toBe(living)
      expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')
    } finally {
      view.unmount()
      page.remove()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }

    expect(disconnect).toHaveBeenCalledOnce()
    expect(removeListener).toHaveBeenCalledWith('scroll', expect.any(Function))
  })

  it('keeps the living expenses section reachable when there are no category totals', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ ...response, categories: [] })
    const view = render()
    await flushPromises()
    expect(view.get('[aria-controls="finance-overview-living"]').text()).toBe('Cheltuieli de trai')
    expect(view.get('#finance-overview-living').text()).toContain('Nu există cheltuieli de trai')
    expect(view.find('.finance-overview__donut').exists()).toBe(false)
    view.unmount()
  })

  it('shows the living expenses total inside the donut and keeps the arcs selectable', async () => {
    const view = render()
    await flushPromises()

    const total = view.get('.finance-overview__donut-total')
    expect(total.findAll('span, strong').map((part) => part.text())).toEqual([
      'Total',
      '150,50',
      'RON',
    ])
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')

    await view.get('.finance-overview__donut circle').trigger('click')
    await flushPromises()
    expect(view.get('.finance__tabs button[aria-pressed=true]').text()).toBe('Transactions')
    expect(api.get).toHaveBeenLastCalledWith(
      expect.stringContaining('category_id=2'),
      expect.anything(),
    )
    view.unmount()
  })

  it('defaults to Overview, displays only living categories, and drills into the same month', async () => {
    const view = render()
    await flushPromises()
    expect(view.get('.finance__tabs button[aria-pressed=true]').text()).toBe('Overview')
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')
    expect(view.get('[data-metric="living_expenses"]').text()).toContain('150,50 RON')
    expect(view.get('.finance-overview__cash-flow').text()).toContain('Surplus lunar')
    expect(view.get('.finance-overview__quality').text()).toContain('Debite neclasificate: 2')
    expect(view.get('.finance-overview__quality').text()).toContain(
      'Tranzacții fără conversie în RON: 1',
    )
    expect(
      view.findAll('.finance-overview__donut circle').map((circle) => circle.attributes('stroke')),
    ).toEqual(['#27806A', '#356095'])
    const [supermarket, transport] = view.findAll('.finance-overview__category')
    expect(supermarket!.text()).toContain('+25,00%')
    expect(transport!.text()).not.toContain('Luna anterioară')
    await supermarket!.trigger('click')
    await flushPromises()
    expect(view.get('.finance__tabs button[aria-pressed=true]').text()).toBe('Transactions')
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions?start_date=2026-12-01&end_date=2026-12-31&page=1&category_id=2&summary_metric=category_expenses&show_fees=0',
      expect.anything(),
    )
    await view.get('.finance__category-filter').trigger('click')
    expect(api.get).toHaveBeenLastCalledWith(
      expect.not.stringContaining('category_id'),
      expect.anything(),
    )
    view.unmount()
  })

  it('shows directional comparisons and keeps the previous amount when the change is unavailable', async () => {
    const changes = ['25.00', '-25.00', '-0.00', null, 'NaN']
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      categories: changes.map((percentage_change, index) => ({
        ...response.categories[0]!,
        id: index + 10,
        percentage_change,
      })),
    })

    const view = render()
    await flushPromises()
    const comparisons = view.findAll('.finance-overview__comparison')
    expect(comparisons).toHaveLength(5)
    expect(comparisons[0]!.get('.finance-overview__change--increase').text()).toMatch(
      /↑\s*\+25,00%/,
    )
    expect(comparisons[1]!.get('.finance-overview__change--decrease').text()).toMatch(/↓\s*−25,00%/)
    expect(comparisons[2]!.get('.finance-overview__change--unchanged').text()).toBe('0,00%')
    for (const comparison of comparisons.slice(3)) {
      expect(comparison.text()).toBe('Luna anterioară: 80,00 RON')
    }
    view.unmount()
  })

  it.each([
    ['100.00', 'increase', /↑\s*\+50,50%/],
    ['200.00', 'decrease', /↓\s*−24,75%/],
    ['150.50', 'unchanged', /^0,00%$/],
    ['0.00', null, null],
    [undefined, null, null],
  ])(
    'compares the Living Expenses card with a previous amount of %s',
    async (previous, direction, label) => {
      vi.mocked(api.get).mockResolvedValueOnce({
        ...response,
        previous_month: previous
          ? { ...response.summary, living_expenses: previous }
          : response.previous_month,
      })

      const view = render()
      await flushPromises()
      const comparison = view
        .get('[data-metric="living_expenses"]')
        .find('.finance-overview__primary-comparison')
      if (direction && label) {
        expect(comparison.get(`.finance-overview__change--${direction}`).text()).toMatch(label)
        expect(comparison.get('small').text()).toBe('vs. luna trecută')
      } else {
        expect(comparison.exists()).toBe(false)
      }
      expect(api.get).toHaveBeenCalledTimes(1)
      view.unmount()
    },
  )

  it('shows only nonzero income rows and compares registered income with the previous month', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      summary: {
        ...response.summary,
        salary_income: '1500.00',
        social_benefits_income: '500.00',
        unclassified_income: '0.00',
      },
      previous_month: { ...response.summary, income: '1600.00' },
    })
    const view = render()
    await flushPromises()

    const card = view.get('.finance-overview__income')
    expect(card.get('[data-metric="income"] strong').text()).toMatch(/2[.\s]000,00 RON/)
    expect(card.get('.finance-overview__primary-comparison').text()).toMatch(/↑\s*\+25,00%/)
    expect(card.get('[data-metric="salary_income"]').text()).toContain('Salariu')
    expect(card.get('[data-metric="social_benefits_income"]').text()).toContain('Ajutoare și alocații')
    expect(card.find('[data-metric="other_income"]').exists()).toBe(false)
    expect(card.find('[data-metric="unclassified_income"]').exists()).toBe(false)
    expect(api.get).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('separates incoming family transfers, negative surplus and saving capacity', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      summary: {
        ...response.summary,
        income: '200.00',
        unclassified_income: '200.00',
        incoming_family_transfers: '100.00',
        total_inflows: '300.00',
        total_outflow: '350.00',
        early_loan_repayments: '70.00',
        monthly_surplus: '-50.00',
        saving_capacity: '20.00',
        saving_capacity_percentage: '10.00',
      },
    })
    const view = render()
    await flushPromises()

    const cash = view.get('.finance-overview__cash-flow')
    expect(cash.get('[data-metric="incoming_family_transfers"] strong').text()).toBe('100,00 RON')
    expect(cash.text()).toContain('Total intrări300,00 RON')
    expect(cash.get('[data-metric="total_outflow"] strong').text()).toBe('350,00 RON')
    expect(cash.get('.finance-overview__surplus.finance-overview__negative').text()).toBe('−50,00 RON')
    expect(cash.get('.finance-overview__saving strong').text()).toBe('20,00 RON')
    expect(cash.get('.finance-overview__saving').text()).toContain('înainte de rambursările anticipate')
    expect(cash.get('.finance-overview__saving').text()).toContain('10,00% din venitul înregistrat')
    expect(api.get).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('hides redundant inflows and an unavailable saving capacity percentage', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      summary: { ...response.summary, saving_capacity_percentage: null },
    })
    const view = render()
    await flushPromises()

    const cash = view.get('.finance-overview__cash-flow')
    expect(cash.find('[data-metric="incoming_family_transfers"]').exists()).toBe(false)
    expect(cash.text()).not.toContain('Total intrări')
    expect(cash.get('.finance-overview__surplus.finance-overview__positive').text()).toMatch(/^\+/)
    expect(cash.get('.finance-overview__saving').text()).not.toContain('%')
    expect(view.find('.finance-overview__income .finance-overview__primary-comparison').exists()).toBe(false)
    view.unmount()
  })

  it('shows unclassified refund drill-down and negative net expenses in both views', async () => {
    const summary = { ...response.summary, living_expenses: '-15.25', unclassified_refunds: '20.00' }
    const category = {
      ...response.categories[0]!, amount_ron: '-15.25', transaction_count: 1,
      previous_month_amount_ron: '-5.00', percentage_change: '-205.00',
    }
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response, summary, categories: [category],
      monthly_trend: [{ month: '2026-12', summary, categories: [category] }],
    })
    const view = render()
    await flushPromises()
    expect(view.get('[data-metric="living_expenses"]').text()).toContain('−15,25 RON')
    expect(view.get('.finance-overview__category').text()).toContain('−5,00 RON')
    expect(view.find('.finance-overview__donut').exists()).toBe(false)
    await view.get('[data-metric="unclassified_refunds"]').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith(expect.stringContaining('summary_metric=unclassified_refunds'), expect.anything())

    await view.get('.finance__tabs button:nth-child(3)').trigger('click')
    await flushPromises()
    expect(view.get('.finance-statistics__amount').text()).toMatch(/−15,25\s*RON/)
    expect(view.find('.finance-chart-track__bar[data-tone="outlined"]').exists()).toBe(true)
    expect(view.get('.finance-comparison__row').text()).toMatch(/−15,25\s*RON/)
    expect(view.get('.finance-comparison__row').text()).toMatch(/−5,00\s*RON/)
    expect(vi.mocked(api.get).mock.calls.filter(([path]) => path.startsWith('/finance/statistics'))).toHaveLength(1)
    view.unmount()
  })

  it('reuses results across tabs, month navigation, and remounts', async () => {
    const pinia = session()
    const view = render(pinia)
    await flushPromises()
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenLastCalledWith('/finance/statistics?month=2026-11')
    await view.get('.finance__tabs button:nth-child(3)').trigger('click')
    await view.get('.finance__tabs button:first-child').trigger('click')
    await view.get('[aria-label="Luna următoare"]').trigger('click')
    view.unmount()
    const returned = render(pinia)
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(returned.find('.finance-overview__primary').exists()).toBe(true)
    returned.unmount()
  })

  it('filters the cached trend and averages completed months with data, including recorded zeroes', async () => {
    const empty: FinanceStatistics['summary'] = {
      income: '0.00',
      salary_income: '0.00',
      social_benefits_income: '0.00',
      other_income: '0.00',
      unclassified_income: '0.00',
      living_expenses: '0.00',
      loan_repayments: '0.00',
      regular_loan_repayments: '0.00',
      early_loan_repayments: '0.00',
      taxes: '0.00',
      family_transfers: '0.00',
      incoming_family_transfers: '0.00',
      bank_fees: '0.00',
      unclassified_expenses: '0.00',
      unclassified_refunds: '0.00',
      total_expenses: '0.00',
      total_outflow: '0.00',
      net_cash_flow: '0.00',
      total_inflows: '0.00',
      monthly_surplus: '0.00',
      saving_capacity: '0.00',
      saving_capacity_percentage: null,
    }
    const months = Array.from(
      { length: 12 },
      (_, index) => `2026-${String(index + 1).padStart(2, '0')}`,
    )
    const expenses: Record<string, string> = {
      '2026-08': '100.00',
      '2026-11': '200.01',
    }
    const categoryTotals: Record<string, FinanceStatistics['monthly_trend'][number]['categories']> =
      {
        '2026-08': [
          {
            id: 8,
            name: 'Restaurante',
            icon: 'food',
            expense_group: 'living',
            amount_ron: '100.00',
            transaction_count: 1,
          },
        ],
        '2026-11': [{ ...response.categories[0]!, amount_ron: '80.00', transaction_count: 1 }],
        '2026-12': response.categories.map((category) => ({ ...category, transaction_count: 1 })),
      }
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      monthly_trend: ['2025-12', ...months].reverse().map((month) => ({
        month,
        categories: categoryTotals[month] ?? [],
        summary:
          month === '2026-12'
            ? response.summary
            : {
                ...empty,
                income: month === '2026-01' ? '20.00' : '0.00',
                living_expenses: expenses[month] ?? '0.00',
              },
      })),
    })

    const view = render()
    await flushPromises()
    await view.get('.finance__tabs button:nth-child(3)').trigger('click')
    const chart = view.get('.finance-statistics__chart')
    const periods = view.get('.finance-statistics__periods')
    const average = view.get('.finance-statistics__average strong')
    expect(periods.get('[aria-pressed="true"]').text()).toBe('12L')
    expect(chart.findAll('time').map((label) => label.attributes('datetime'))).toEqual(months)
    const [january, february] = chart.findAll('li')
    expect(january!.text()).toMatch(/0,00\s+RON/)
    expect(january!.find('.finance-chart-track__bar').exists()).toBe(true)
    expect(february!.text()).toContain('Fără date')
    expect(february!.find('.finance-chart-track__bar').exists()).toBe(false)
    const selected = chart.get('[aria-current="date"]')
    expect(selected.get('time').attributes('datetime')).toBe('2026-12')
    expect(selected.text()).toMatch(/150,50\s+RON/)
    expect(average.text()).toMatch(/^100,00\s+RON$/)

    await periods.get('button:nth-child(2)').trigger('click')
    expect(periods.get('[aria-pressed="true"]').text()).toBe('6L')
    expect(chart.findAll('time').map((label) => label.attributes('datetime'))).toEqual(
      months.slice(-6),
    )
    expect(average.text()).toMatch(/^150,01\s+RON$/)

    await periods.get('button:first-child').trigger('click')
    expect(periods.get('[aria-pressed="true"]').text()).toBe('3L')
    expect(chart.findAll('time').map((label) => label.attributes('datetime'))).toEqual(
      months.slice(-3),
    )
    expect(chart.get('[aria-current="date"] time').attributes('datetime')).toBe('2026-12')
    expect(average.text()).toMatch(/^200,01\s+RON$/)

    const category = view.get<HTMLSelectElement>('[aria-label="Categorie"]')
    expect(category.findAll('option').map((option) => option.text())).toEqual([
      'Toate categoriile',
      'Restaurante',
      'Supermarket',
      'Transport',
    ])
    expect(category.element.selectedIndex).toBe(0)
    await category.setValue('2')
    const [october, november, december] = chart.findAll('li')
    expect(october!.text()).toContain('Fără date')
    expect(november!.text()).toMatch(/80,00\s+RON/)
    expect(december!.text()).toMatch(/100,00\s+RON/)
    expect(average.text()).toMatch(/^80,00\s+RON$/)

    await category.setValue('8')
    expect(november!.text()).toMatch(/0,00\s+RON/)
    expect(average.text()).toMatch(/^0,00\s+RON$/)
    await periods.get('button:nth-child(2)').trigger('click')
    expect(average.text()).toMatch(/^50,00\s+RON$/)
    await category.setValue(category.findAll('option')[0]!.element.value)
    expect(average.text()).toMatch(/^150,01\s+RON$/)
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')

    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      monthly_trend: [{ month: '2026-11', categories: [], summary: response.summary }],
    })
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    expect(view.get('.finance-statistics__average strong').text()).toMatch(/^150,50\s+RON$/)
    view.unmount()
  })

  it('summarizes active merchants for the header month with an independent, local category filter', async () => {
    const merchants: FinanceStatistics['merchants'] = [
      {
        id: 1,
        name: 'Market Mic',
        category_id: 2,
        logo: null,
        amount_ron: '40.00',
        transaction_count: 4,
        average_amount_ron: '10.00',
      },
      {
        id: 2,
        name: 'Market Mare',
        category_id: 2,
        logo: '/images/market.svg',
        amount_ron: '160.00',
        transaction_count: 2,
        average_amount_ron: '80.00',
      },
      {
        id: 3,
        name: 'Market Inactiv',
        category_id: 2,
        logo: null,
        amount_ron: '0.00',
        transaction_count: 0,
        average_amount_ron: null,
      },
      {
        id: 4,
        name: 'Transport Local',
        category_id: 3,
        logo: null,
        amount_ron: '50.00',
        transaction_count: 2,
        average_amount_ron: '25.00',
      },
    ]
    vi.mocked(api.get).mockResolvedValueOnce({ ...response, merchants })

    const view = render()
    await flushPromises()
    await view.get('.finance__tabs button:nth-child(3)').trigger('click')
    const section = view.get('.finance-merchants')
    const category = section.get<HTMLSelectElement>('select')
    const trendCategory = view.get<HTMLSelectElement>('.finance-statistics select')
    expect(category.element.selectedOptions[0]?.textContent).toBe('Supermarket')
    expect(section.findAll('dd').map((item) => item.text().replace(/\s/g, ' '))).toEqual([
      '200,00 RON',
      '6',
      '33,33 RON',
      '2',
    ])
    const [large, small] = section.findAll('.finance-merchants__row')
    expect(large!.get('.finance-merchants__name').text()).toBe('Market Mare')
    expect(small!.get('.finance-merchants__name').text()).toBe('Market Mic')
    expect(section.findAll('.finance-merchants__row')).toHaveLength(2)
    expect(large!.text()).toMatch(/160,00\s+RON.*2 tranzacții.*80,00\s+RON.*80%/)
    expect(small!.get('path').attributes('d')).toBe(categoryIcons.cart)
    const logo = large!.get('img')
    expect(logo.attributes('src')).toBe('/images/market.svg')
    await logo.trigger('error')
    expect(large!.get('path').attributes('d')).toBe(categoryIcons.cart)

    await trendCategory.setValue('2')
    await category.setValue('3')
    expect(trendCategory.element.value).toBe('2')
    expect(section.findAll('.finance-merchants__name').map((name) => name.text())).toEqual([
      'Transport Local',
    ])
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')

    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      merchants: [
        { ...merchants[3]!, amount_ron: '18.00', transaction_count: 3, average_amount_ron: '6.00' },
      ],
    })
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    const previous = view.get('.finance-merchants')
    expect(previous.get<HTMLSelectElement>('select').element.value).toBe('3')
    expect(previous.findAll('dd').map((item) => item.text().replace(/\s/g, ' '))).toEqual([
      '18,00 RON',
      '3',
      '6,00 RON',
      '1',
    ])
    expect(api.get).toHaveBeenLastCalledWith('/finance/statistics?month=2026-11')
    expect(api.get).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('compares living categories by absolute difference on a common scale', async () => {
    const [supermarket, transport, taxes] = response.categories
    vi.mocked(api.get).mockResolvedValueOnce({
      ...response,
      categories: [
        { ...supermarket!, amount_ron: '120.00', previous_month_amount_ron: '20.00' },
        { ...transport!, amount_ron: '10.00', previous_month_amount_ron: '200.00' },
        {
          ...transport!,
          id: 8,
          name: 'Restaurante',
          amount_ron: '0.00',
          previous_month_amount_ron: '30.00',
        },
        taxes!,
      ],
    })

    const view = render()
    await flushPromises()
    await view.get('.finance__tabs button:nth-child(3)').trigger('click')
    const comparison = view.get('.finance-merchants + .finance-comparison')
    expect(comparison.get('.finance-comparison__partial').text()).toContain('este în curs')
    const rows = comparison.findAll('.finance-comparison__row')
    expect(rows.map((row) => row.get('strong').text())).toEqual([
      'Transport',
      'Supermarket',
      'Restaurante',
    ])
    const [largest, next] = rows
    expect(largest!.get('.decrease').text()).toMatch(/↓\s*190,00\s+RON/)
    expect(next!.get('.increase').text()).toMatch(/↑\s*100,00\s+RON/)
    expect(largest!.get('.finance-comparison__bar--current').attributes('style')).toContain(
      'width: 5%',
    )
    expect(largest!.findAll('.finance-comparison__bar')[1]!.attributes('style')).toContain(
      'width: 100%',
    )
    expect(next!.get('.finance-comparison__bar--current').attributes('style')).toContain(
      'width: 60%',
    )
    expect(next!.findAll('.finance-comparison__amount').map((amount) => amount.text())).toEqual([
      expect.stringMatching(/dec\. 2026.*120,00\s+RON/),
      expect.stringMatching(/nov\. 2026.*20,00\s+RON/),
    ])
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')
    view.unmount()
  })

  it.each([
    ['0.00', false],
    ['20.00', true],
  ])(
    'distinguishes an empty prior month from recorded zeroes with prior income of %s',
    async (income, hasData) => {
      vi.setSystemTime(new Date(2027, 0, 15, 12))
      vi.mocked(api.get).mockResolvedValueOnce({
        ...response,
        categories: [{ ...response.categories[0]!, previous_month_amount_ron: '0.00' }],
        previous_month: { ...response.previous_month, income },
      })
      const view = render()
      await flushPromises()
      await view.get('.finance__tabs button:nth-child(3)').trigger('click')
      const comparison = view.get('.finance-comparison')
      const previous = comparison.findAll('.finance-comparison__amount')[1]!
      expect(previous.find('.finance-comparison__bar').exists()).toBe(hasData)
      if (hasData) {
        expect(previous.text()).toMatch(/0,00\s+RON/)
        expect(comparison.get('.increase').text()).toMatch(/↑\s*100,00\s+RON/)
      } else {
        expect(previous.text()).toContain('Fără date')
        expect(comparison.get('.finance-comparison__difference').text()).toBe('Fără comparație')
      }
      view.unmount()
    },
  )

  it('drills down from each Statistics section once and replaces stale transaction filters', async () => {
    const trend = ['2026-10', '2026-11', '2026-12'].map((month) => ({
      month,
      summary: response.summary,
      categories: [],
    }))
    const stats: FinanceStatistics = {
      ...response,
      monthly_trend: trend,
      merchants: [
        {
          id: 7,
          name: 'Market Mare',
          category_id: 2,
          logo: null,
          amount_ron: '75.00',
          transaction_count: 1,
          average_amount_ron: '75.00',
        },
      ],
    }
    vi.mocked(api.get).mockImplementation(async (path) =>
      path.startsWith('/finance/statistics?') ? stats : list,
    )
    const view = render()
    await flushPromises()
    const statsTab = view.get('.finance__tabs button:nth-child(3)')
    await statsTab.trigger('click')
    await view.get('.finance-statistics__periods button:first-child').trigger('click')
    await view.get<HTMLSelectElement>('.finance-statistics select').setValue('2')

    async function drill(selector: string, query: string) {
      const before = vi.mocked(api.get).mock.calls.length
      const button = view.get(selector)
      expect(button.get('.finance-statistics__chevron').attributes('aria-hidden')).toBe('true')
      await button.trigger('click')
      await flushPromises()
      expect(view.get('.finance__tabs button[aria-pressed=true]').text()).toBe('Transactions')
      expect(api.get).toHaveBeenCalledTimes(before + 1)
      expect(api.get).toHaveBeenLastCalledWith('/finance/transactions?' + query, expect.anything())
    }

    const november = 'start_date=2026-11-01&end_date=2026-11-30&page=1'
    await drill(
      '.finance-statistics__chart li:nth-child(2) button',
      november + '&category_id=2&summary_metric=category_expenses&show_fees=0',
    )
    expect(view.get('.finance__category-filter').text()).toContain('Supermarket')
    await view.get<HTMLSelectElement>('[aria-label="Furnizor"]').setValue('nexo')
    await statsTab.trigger('click')
    await flushPromises()
    expect(view.get('.finance-statistics__periods [aria-pressed="true"]').text()).toBe('3L')
    await drill('.finance-merchants__row button', november + '&merchant_id=7&summary_metric=merchant_expenses&show_fees=1')
    expect(view.get('.finance__merchant-filter').text()).toContain('Market Mare')
    expect(view.find('.finance__category-filter').exists()).toBe(false)

    await statsTab.trigger('click')
    await drill(
      '.finance-comparison__row:first-child button',
      november + '&category_id=3&summary_metric=category_expenses&show_fees=0',
    )
    expect(view.get('.finance__category-filter').text()).toContain('Transport')
    expect(view.find('.finance__merchant-filter').exists()).toBe(false)
    await statsTab.trigger('click')
    const category = view.get<HTMLSelectElement>('.finance-statistics select')
    await category.setValue(category.get('option').element.value)
    await drill(
      '.finance-statistics__chart li:first-child button',
      'start_date=2026-10-01&end_date=2026-10-31&page=1&summary_metric=living_expenses&show_fees=0',
    )
    expect(view.find('.finance__category-filter').exists()).toBe(false)
    view.unmount()
  })

  it('shows cash withdrawals as unavailable with an older statistics response', async () => {
    const view = render()
    await flushPromises()
    const card = view.get('[data-metric="cash_withdrawals"]')
    expect(card.text()).toContain('Retrageri numerar')
    expect(card.get('strong').text()).toBe('—')
    expect(card.attributes('disabled')).toBeDefined()
    await card.trigger('click')
    expect(api.get).toHaveBeenCalledExactlyOnceWith('/finance/statistics?month=2026-12')
    view.unmount()
  })

  it('drills down from each Overview KPI with the selected month and one transaction request', async () => {
    vi.mocked(api.get).mockImplementation(async (path) =>
      path.startsWith('/finance/statistics?')
        ? {
            ...response,
            summary: {
              ...response.summary,
              salary_income: '1000.00',
              social_benefits_income: '250.00',
              other_income: '200.00',
              unclassified_income: '550.00',
              incoming_family_transfers: '20.00',
              cash_withdrawals: '125.50',
              total_inflows: '2020.00',
            },
          }
        : list,
    )
    const view = render()
    await flushPromises()
    await view.get('[aria-label="Luna anterioară"]').trigger('click')
    await flushPromises()
    const overviewTab = view.get('.finance__tabs button:first-child')
    const metrics = [
      'income',
      'salary_income',
      'social_benefits_income',
      'other_income',
      'unclassified_income',
      'living_expenses',
      'regular_loan_repayments',
      'family_transfers',
      'taxes',
      'bank_fees',
      'early_loan_repayments',
      'unclassified_expenses',
      'cash_withdrawals',
      'incoming_family_transfers',
      'total_expenses',
      'total_outflow',
    ]
    expect(view.findAll('.finance-overview button[data-metric]')).toHaveLength(metrics.length)
    const cashCard = view.get('[aria-label="Alte ieșiri"] [data-metric="cash_withdrawals"]')
    expect(cashCard.text()).toContain('Retrageri numerar')
    expect(cashCard.get('strong').text()).toBe('125,50 RON')

    for (const metric of metrics) {
      const before = vi.mocked(api.get).mock.calls.length
      const button = view.get(`button[data-metric="${metric}"]`)
      expect(button.get('.finance-overview__chevron').attributes('aria-hidden')).toBe('true')
      await button.trigger('click')
      await flushPromises()
      expect(view.get('.finance__tabs button[aria-pressed=true]').text()).toBe('Transactions')
      expect(view.find('.finance__summary-filter').exists()).toBe(true)
      if (metric === 'cash_withdrawals') {
        expect(view.get('.finance__summary-filter').text()).toContain('Retrageri numerar')
      }
      expect(view.find('.finance__filters').exists()).toBe(false)
      expect(api.get).toHaveBeenCalledTimes(before + 1)
      expect(api.get).toHaveBeenLastCalledWith(
        `/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&page=1&summary_metric=${metric}&show_fees=0`,
        expect.anything(),
      )
      await overviewTab.trigger('click')
    }

    await view.get('.finance__tabs button:nth-child(2)').trigger('click')
    await view.get('.finance__summary-filter').trigger('click')
    expect(view.find('.finance__filters').exists()).toBe(true)
    expect(api.get).toHaveBeenLastCalledWith(
      '/finance/transactions?start_date=2026-11-01&end_date=2026-11-30&page=1&show_fees=0',
      expect.anything(),
    )
    view.unmount()
  })

  it('deduplicates in-flight requests and discards results invalidated by a mutation or a session change', async () => {
    const pinia = session()
    const store = useFinanceStatisticsStore(pinia)
    let finish!: (data: FinanceStatistics) => void
    vi.mocked(api.get).mockReturnValueOnce(
      new Promise<FinanceStatistics>((resolve) => (finish = resolve)),
    )
    const before = store.load('2026-12')
    await store.load('2026-12')
    expect(api.get).toHaveBeenCalledTimes(1)
    store.invalidate('2026-11')
    await store.load('2026-12')
    finish({ ...response, categories: [] })
    await before
    expect(store.entries.get('2026-12')).toEqual({ status: 'ready', data: response })
    useAuthStore(pinia).sessionRevision++
    expect(store.entries.size).toBe(0)
    await store.load('2026-12')
    expect(api.get).toHaveBeenCalledTimes(3)
  })

  it('shows a loading state, a retry, and an empty month without zero KPIs', async () => {
    vi.mocked(api.get)
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({
        ...response,
        categories: [],
        data_quality: {
          unclassified_debits: { transaction_count: 0, amount_ron: '0.00' },
          missing_amount_ron: [],
          transactions_by_provider: { ing: 0, nexo: 0 },
        },
      })
    const view = render()
    expect(view.text()).toContain('Se încarcă')
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain('Nu am putut încărca')
    await view.get('.finance__status--error button').trigger('click')
    await flushPromises()
    expect(view.text()).toContain('Nu există tranzacții înregistrate')
    expect(view.find('.finance-overview__primary').exists()).toBe(false)
    expect(api.get).toHaveBeenCalledTimes(2)
    view.unmount()
  })

  it('refreshes Overview after classification and import without listing transactions', async () => {
    const view = render()
    await flushPromises()
    vi.mocked(api.post).mockResolvedValueOnce({ classified: 1, remaining: 0 })
    await view.get('[aria-label="Opțiuni Finance"]').trigger('click')
    await view.get('.finance-dialog__menu button').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(2)
    vi.mocked(api.post).mockResolvedValueOnce({
      parsed: 1,
      imported: 1,
      duplicates: 0,
      errors: [],
      latest_imported_month: '2026-11',
    })
    await view.get('[aria-label="Importă extras"]').trigger('click')
    const input = view.get('input[type=file]')
    Object.defineProperty(input.element, 'files', { value: [new File(['fixture'], 'ing.csv')] })
    await input.trigger('change')
    await view.get('form').trigger('submit')
    await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(3)
    expect(api.get).toHaveBeenLastCalledWith('/finance/statistics?month=2026-11')
    view.unmount()
  })
})
