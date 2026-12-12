import { api } from '@/services/api'

export type TransactionProvider = 'ing' | 'nexo'
export type TransactionType = 'debit' | 'credit' | 'exchange' | 'transfer' | 'fee'
export type ExpenseGroup = 'living' | 'loan' | 'tax' | 'family' | 'fee'

export interface FinanceCategory {
  id: number
  name: string
  icon: string
  color: string
  expense_group?: ExpenseGroup
}

export interface FinanceMerchant {
  id: number
  name: string
  category_id: number
  logo_url: string | null
  aliases?: string[]
}

export interface FinanceCatalog {
  categories: FinanceCategory[]
  merchants: FinanceMerchant[]
}

export interface FinanceTransaction {
  uuid: string
  original_tx_id: string
  transaction_date: string
  provider: TransactionProvider
  tx_type: TransactionType
  amount: string
  currency: string
  amount_ron: string | null
  exchange_rate: string | null
  to: string | null
  merchant_id?: number | null
  category_id?: number | null
  merchant?: FinanceMerchant | null
  category?: FinanceCategory | null
  details: {
    merchant?: string
    recipient?: string
    sender?: string
    original_type?: string
    description?: string
    direction?: 'outgoing' | 'incoming'
    exchange?: { source: string; effective_date?: string; estimated?: boolean }
    authorization_number?: string
    authorization_date?: string
    terminal?: string
    location?: string
    notes?: string
    linked_transactions?: {
      original_tx_id: string
      original_type?: string
      input_amount?: string
      input_currency?: string
      output_amount?: string
      output_currency?: string
    }[]
  } | null
}

export interface TransactionEdit {
  to?: string | null
  tx_type?: TransactionType
  transaction_date?: string
  amount_ron?: string | null
  notes?: string | null
  merchant_id?: number | null
  category_id?: number | null
}

interface TransactionFilters {
  provider: TransactionProvider | ''
  txType: TransactionType | ''
  showFees: boolean
  categoryId?: number
  merchantId?: number
  summaryMetric?: FinanceSummaryMetric
}

interface TransactionPage {
  data: FinanceTransaction[]
  links: { next: string | null }
}

export interface ImportSummary {
  parsed: number
  imported: number
  duplicates: number
  errors: string[]
  latest_imported_month: string | null
  consolidated?: number
  missing_conversions?: { original_tx_id: string; currency: string; transaction_date: string }[]
  rejected?: string[]
  pending?: string[]
  unsupported?: string[]
}

export interface FinanceStatisticsSummary {
  income: string
  living_expenses: string
  loan_repayments: string
  taxes: string
  family_transfers: string
  bank_fees: string
  unclassified_expenses: string
  total_expenses: string
  total_outflow: string
  net_cash_flow: string
}

export type FinanceSummaryMetric = Exclude<keyof FinanceStatisticsSummary, 'net_cash_flow'>

export interface FinanceStatisticsCategory extends FinanceCategory {
  expense_group: ExpenseGroup
  amount_ron: string
  percentage_within_group: string
  previous_month_amount_ron: string
  percentage_change: string | null
}

export interface FinanceStatisticsMerchant {
  id: number
  name: string
  logo: string | null
  category_id: number
  amount_ron: string
  transaction_count: number
  average_amount_ron: string | null
}

export interface FinanceStatistics {
  summary: FinanceStatisticsSummary
  previous_month: FinanceStatisticsSummary
  categories: FinanceStatisticsCategory[]
  merchants: FinanceStatisticsMerchant[]
  monthly_trend: {
    month: string
    summary: FinanceStatisticsSummary
    categories: (Pick<
      FinanceStatisticsCategory,
      'id' | 'name' | 'icon' | 'expense_group' | 'amount_ron'
    > & {
      transaction_count: number
    })[]
  }[]
  data_quality: {
    unclassified_debits: { transaction_count: number; amount_ron: string }
    missing_amount_ron: { tx_type: TransactionType; currency: string; transaction_count: number }[]
    transactions_by_provider: Record<TransactionProvider, number>
  }
}

export function getFinanceStatistics(month: string) {
  return api.get<FinanceStatistics>(`/finance/statistics?${new URLSearchParams({ month })}`)
}

export function listTransactions(
  startDate: string,
  endDate: string,
  page: number,
  signal: AbortSignal,
  filters: TransactionFilters,
) {
  const query = new URLSearchParams({
    start_date: startDate,
    end_date: endDate,
    page: String(page),
  })
  if (filters.provider) query.set('provider', filters.provider)
  if (filters.txType) query.set('tx_type', filters.txType)
  if (filters.categoryId !== undefined) query.set('category_id', String(filters.categoryId))
  if (filters.merchantId !== undefined) query.set('merchant_id', String(filters.merchantId))
  if (filters.summaryMetric !== undefined) query.set('summary_metric', filters.summaryMetric)
  query.set('show_fees', filters.showFees ? '1' : '0')
  return api.get<TransactionPage>(`/finance/transactions?${query}`, { signal })
}

export async function getTransaction(uuid: string, signal: AbortSignal) {
  return (await api.get<{ data: FinanceTransaction }>(`/finance/transactions/${uuid}`, { signal }))
    .data
}

export async function updateTransaction(uuid: string, data: TransactionEdit) {
  return (await api.patch<{ data: FinanceTransaction }>(`/finance/transactions/${uuid}`, data)).data
}

export function deleteTransaction(uuid: string) {
  return api.delete<void>(`/finance/transactions/${uuid}`)
}

export function getFinanceCatalog() {
  return api.get<FinanceCatalog>('/finance/catalog')
}

export function classifyTransactions() {
  return api.post<{ classified: number; remaining: number }>('/finance/transactions/classify')
}

export async function saveFinanceCategory(id: number | null, data: Omit<FinanceCategory, 'id'>) {
  const path = '/admin/finance/categories'
  return (
    await (id === null
      ? api.post<{ data: FinanceCategory }>(path, data)
      : api.patch<{ data: FinanceCategory }>(`${path}/${id}`, data))
  ).data
}

export async function saveFinanceMerchant(id: number | null, data: FormData) {
  const path = '/admin/finance/merchants'
  if (id !== null) data.set('_method', 'PATCH')
  return (await api.post<{ data: FinanceMerchant }>(id === null ? path : `${path}/${id}`, data))
    .data
}

export function importTransactions(provider: string, file: File) {
  const data = new FormData()
  data.set('provider', provider)
  data.set('file', file)
  return api.post<ImportSummary>('/finance/import', data)
}
