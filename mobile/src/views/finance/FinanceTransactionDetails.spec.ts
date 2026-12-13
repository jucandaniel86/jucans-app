// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FinanceTransaction } from '@/services/financeApi'
import FinanceTransactionDetails from './FinanceTransactionDetails.vue'

const transaction: FinanceTransaction = {
  uuid: 'first',
  original_tx_id: 'DEMO-ORIGINAL',
  transaction_date: '2026-12-10T00:00:00Z',
  provider: 'ing',
  tx_type: 'debit',
  amount: '75.50000000',
  currency: 'RON',
  amount_ron: '75.50',
  exchange_rate: '1.0000000000',
  to: 'Recipient from statement',
  merchant: { id: 1, name: 'Classified merchant', category_id: 2, logo_url: '/images/logo.png' },
  category: { id: 2, name: 'Supermarket', icon: 'cart', color: '#27806A' },
  details: {
    description: 'Provider description',
    terminal: 'Terminal A',
    notes: 'Personal note',
    exchange: { source: 'nexo_csv', effective_date: '2026-12-10', estimated: false },
  },
}

function render(overrides: Partial<FinanceTransaction> = {}, sign = '−') {
  const row = { ...transaction, ...overrides }
  return mount(FinanceTransactionDetails, {
    props: {
      transaction: row,
      typeLabel: row.tx_type === 'credit' ? 'Încasare' : 'Plată',
      sign,
      iconPath: 'M1 1h2',
    },
  })
}

describe('Finance transaction details', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the signed RON summary and keeps provider information collapsed', async () => {
    const view = render()
    const summary = view.get('.transaction-summary')
    expect(summary.text()).toContain('Classified merchant')
    expect(summary.text()).toContain('Supermarket')
    expect(summary.get('time').text()).toMatch(/10 decembrie 2026.*00:00 UTC/)
    const amount = summary.get('.transaction-summary__amount')
    expect(amount.text()).toBe('−75,50 RON')
    expect(amount.attributes('data-type')).toBe('debit')
    expect(view.get('.transaction-fields').text()).toContain('Personal note')

    const technical = view.get<HTMLDetailsElement>('details')
    expect(technical.element.open).toBe(false)
    expect(technical.get('summary').text()).toBe('Detalii tehnice')
    expect(technical.text()).toContain('Provider description')
    expect(technical.text()).toContain('Terminal A')
    expect(technical.text()).not.toContain('Curs de schimb')
    expect(technical.text()).not.toContain('Sursa cursului')
    await summary.get('img').trigger('error')
    expect(summary.get('svg path').attributes('d')).toBe('M1 1h2')
  })

  it('displays income in the original currency when the conversion is missing and retains exact values', () => {
    const view = render(
      {
        tx_type: 'credit',
        amount: '0.01234567',
        amount_ron: null,
        currency: 'BTC',
        exchange_rate: null,
        merchant: null,
        category: null,
        to: null,
        details: {
          linked_transactions: [
            { original_tx_id: 'TECHNICAL', input_amount: '1234.567', input_currency: 'EUR' },
          ],
        },
      },
      '+',
    )
    expect(view.get('.transaction-summary__merchant').text()).toBe('Încasare')
    expect(view.get('.transaction-summary__amount').text()).toBe('+0,01 BTC')
    expect(view.get('.transaction-summary__amount').attributes('data-type')).toBe('credit')
    expect(view.get('details').text()).toContain('0.01234567 BTC')
    expect(view.get('.transaction-technical__linked').text()).toContain('1.234,57 EUR')
    expect(view.get('.transaction-technical__linked').text()).toContain('1234.567 EUR')
  })

  it('keeps the original and exchange information for a converted transaction and copies its ID', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const view = render({ currency: 'EUR', amount: '15.10', exchange_rate: '5.0000000000' })
    expect(view.get('.transaction-fields').text()).toContain('15,10 EUR')
    const technical = view.get<HTMLDetailsElement>('details')
    technical.element.open = true
    expect(technical.text()).toContain('Curs de schimb')
    expect(technical.text()).toContain('Extras Nexo')
    await technical.get('button').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('DEMO-ORIGINAL')
    expect(technical.get('[role="status"]').text()).toBe('ID copiat.')
    await technical.get('button').trigger('click')
    await flushPromises()
    expect(technical.get('[role="status"]').text()).toContain('Selectează ID-ul')
  })
})
