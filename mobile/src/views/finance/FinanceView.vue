<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import AppModal from '@/components/app/AppModal.vue'
import { ApiError } from '@/services/api'
import { useFinanceStatisticsStore } from '@/stores/financeStatistics'
import { useNotificationStore } from '@/stores/notifications'
import FinanceOverview from './FinanceOverview.vue'
import FinanceHistoryView from './FinanceHistoryView.vue'
import FinanceMonthNavigator from './FinanceMonthNavigator.vue'
import FinanceSimulator from './FinanceSimulator.vue'
import FinanceStatistics from './FinanceStatistics.vue'
import FinanceTransactionDetails from './FinanceTransactionDetails.vue'
import FinanceRuleHistoryPreview from './FinanceRuleHistoryPreview.vue'
import { categoryIcons } from './categoryIcons'
import { financeMonth } from './financeMonth'
import type { SimulatorBudget } from './financeSimulatorBudget'
import { useFinanceHistory } from './useFinanceHistory'
import {
  classifyTransactions,
  createFinanceClassificationRule,
  deleteTransaction,
  getFinanceCatalog,
  getTransaction,
  importTransactions,
  listFinanceClassificationRules,
  listTransactions,
  updateTransaction,
  type FinanceTransaction,
  type FinanceCatalog,
  type FinanceStatisticsCategory,
  type FinanceStatisticsMerchant,
  type FinanceSummaryMetric,
  type ImportSummary,
  type TransactionEdit,
  type TransactionProvider,
  type TransactionType,
} from '@/services/financeApi'

const props = defineProps<{ initialMonth?: string }>()
const month = ref(financeMonth(props.initialMonth))
const monthKey = computed(() => month.value.toISOString().slice(0, 7))
const tabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'statistics', label: 'Statistics' },
  { id: 'history', label: 'History' },
] as const
const tab = ref<(typeof tabs)[number]['id']>('overview')
const statisticsOpened = ref(false)
const historyOpened = ref(false)
const historyRevision = ref(0)
const categoryFilter = ref<Pick<FinanceStatisticsCategory, 'id' | 'name'> | null>(null)
const merchantFilter = ref<Pick<FinanceStatisticsMerchant, 'id' | 'name'> | null>(null)
const summaryFilter = ref<{ key: FinanceSummaryMetric; name: string } | null>(null)
const transactionMetric = computed(() => summaryFilter.value?.key ??
  (categoryFilter.value ? 'category_expenses' : merchantFilter.value ? 'merchant_expenses' : undefined))
const statistics = useFinanceStatisticsStore()
const transactions = ref<FinanceTransaction[]>([])
const transactionsReady = ref(false)
const nextPage = ref<number | null>(null)
const loading = ref(false)
const listError = ref('')
const typeFilter = ref<TransactionType | ''>('')
const providerFilter = ref<TransactionProvider | ''>('')
const showFees = ref(false)
const paginationChanged = ref(false)
let listing: AbortController | undefined
let mounted = true

const importOpen = ref(false)
const importing = ref(false)
const provider = ref('ing')
const file = ref<File | null>(null)
const summary = ref<ImportSummary | null>(null)
const importError = ref('')
const importButton = ref<HTMLButtonElement>()
const providerInput = ref<HTMLSelectElement>()
const notifications = useNotificationStore()

const activeRow = ref<FinanceTransaction | null>(null)
const dialog = ref<'finance-menu' | 'menu' | 'details' | 'edit' | 'rule-history' | 'simulator' | null>(null)
const simulatorContent = ref<HTMLElement>()
const currentMonth = financeMonth()
const simulatorObjective = reactive({
  name: '',
  amount: '',
  currency: 'RON' as 'RON' | 'EUR',
  duration: '6',
  startMonth: new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 7),
})
const simulatorBudget = ref<SimulatorBudget>({
  period: 3,
  inflows: null,
  outflows: null,
  exchangeRate: '',
})
const {
  entry: historyEntry,
  referenceEntry,
  retry: retryHistory,
} = useFinanceHistory({
  month: () => monthKey.value,
  active: () => tab.value === 'history' || dialog.value === 'simulator',
  revision: () => historyRevision.value,
  referencePeriod: () => (dialog.value === 'simulator' ? simulatorBudget.value.period : undefined),
})
const actionError = ref('')
const loadingDetails = ref(false)
const saving = ref(false)
const classifying = ref(false)
const catalog = ref<FinanceCatalog>()
const loadingCatalog = ref(false)
const catalogError = ref('')
const createRule = ref(false)
const includeHistory = ref(false)
const ruleSource = ref<ReturnType<typeof originalRuleSource>>(null)
const changedEditMonths = new Set<string>()
let editNeedsRelisting = false
let editClassificationRecorded = false
let ruleRequest: AbortController | undefined
const draft = ref({
  to: '',
  tx_type: 'debit' as TransactionType,
  date: '',
  amount_ron: '',
  notes: '',
  merchant: null as number | null,
  category: null as number | null,
})
let detailsRequest: AbortController | undefined
let menuTrigger: HTMLButtonElement | null = null

const dialogTitle = computed(() => {
  if (dialog.value === 'details') return 'Detalii tranzacție'
  if (dialog.value === 'edit') return 'Editează tranzacția'
  if (dialog.value === 'rule-history') return 'Previzualizare tranzacții istorice'
  if (dialog.value === 'finance-menu') return 'Opțiuni Finance'
  if (dialog.value === 'simulator') return 'Simulator'
  return 'Acțiuni tranzacție'
})

const dayFormat = new Intl.DateTimeFormat('ro-RO', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const numberFormat = new Intl.NumberFormat('ro-RO')
const typeLabels = {
  debit: 'Plată',
  credit: 'Încasare',
  refund: 'Retur',
  transfer: 'Transfer',
  exchange: 'Schimb valutar',
  fee: 'Comision',
}
const typeIcons: Record<TransactionType, string> = {
  debit: 'M3 5h18v14H3zM3 10h18m-14 5h3',
  credit: 'M12 4v13m-5-5 5 5 5-5M4 20h16',
  refund: 'M8 5 4 9l4 4M4 9h11a5 5 0 0 1 0 10h-3',
  transfer: 'M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4',
  exchange: 'm17 3 4 4-4 4m4-4H7a4 4 0 0 0-4 4m4 10-4-4 4-4m-4 4h14a4 4 0 0 0 4-4',
  fee: 'm5 19 14-14M9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
}

const groups = computed(() => {
  const days = new Map<string, FinanceTransaction[]>()
  for (const transaction of transactions.value) {
    const date = transaction.transaction_date.slice(0, 10)
    if (!days.has(date)) days.set(date, [])
    days.get(date)?.push(transaction)
  }
  return days
})

async function loadPage(page = 1) {
  listing?.abort()
  const request = new AbortController()
  listing = request
  const start = month.value.toISOString().slice(0, 10)
  const end = new Date(Date.UTC(month.value.getUTCFullYear(), month.value.getUTCMonth() + 1, 0))
    .toISOString()
    .slice(0, 10)

  if (page === 1) {
    transactionsReady.value = false
    transactions.value = []
    nextPage.value = null
    paginationChanged.value = false
  }
  loading.value = true
  listError.value = ''

  try {
    const result = await listTransactions(start, end, page, request.signal, {
      provider: providerFilter.value,
      txType: typeFilter.value,
      showFees: showFees.value,
      categoryId: categoryFilter.value?.id,
      merchantId: merchantFilter.value?.id,
      summaryMetric: transactionMetric.value,
    })
    if (request.signal.aborted) return
    transactions.value.push(...result.data)
    nextPage.value = result.links.next ? page + 1 : null
    transactionsReady.value = true
  } catch {
    if (!request.signal.aborted) listError.value = 'Nu am putut încărca tranzacțiile.'
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}

function changeMonth(offset: number) {
  month.value = new Date(
    Date.UTC(month.value.getUTCFullYear(), month.value.getUTCMonth() + offset, 1),
  )
  refreshTransactions()
}

function refreshTransactions() {
  if (tab.value === 'transactions') {
    void loadPage()
  } else {
    listing?.abort()
    transactionsReady.value = false
    loading.value = false
  }
}

function selectTab(selected: typeof tab.value) {
  tab.value = selected
  if (selected === 'statistics') statisticsOpened.value = true
  if (selected === 'history') historyOpened.value = true
  if (selected === 'transactions' && !transactionsReady.value && !loading.value) void loadPage()
}

function invalidateFinanceStatistics(...months: string[]) {
  statistics.invalidate(...months)
  historyRevision.value++
}

function openTransactions(
  category: typeof categoryFilter.value = null,
  merchant: typeof merchantFilter.value = null,
  summary: typeof summaryFilter.value = null,
) {
  categoryFilter.value = category
  merchantFilter.value = merchant
  summaryFilter.value = summary
  typeFilter.value = ''
  providerFilter.value = ''
  showFees.value = merchant !== null
  tab.value = 'transactions'
  void loadPage()
}

function openMonthTransactions(
  selectedMonth: string,
  category?: NonNullable<typeof categoryFilter.value>,
) {
  month.value = new Date(`${selectedMonth}-01T00:00:00Z`)
  openTransactions(category, null, category ? null : { key: 'living_expenses', name: 'Cheltuieli de trai' })
}

function clearCategoryFilter() {
  categoryFilter.value = null
  void loadPage()
}

function clearMerchantFilter() {
  merchantFilter.value = null
  void loadPage()
}

function clearSummaryFilter() {
  summaryFilter.value = null
  void loadPage()
}

function loadNextPage() {
  if (!loading.value && nextPage.value !== null) {
    void loadPage(paginationChanged.value ? 1 : nextPage.value)
  }
}

function openMenu(row: FinanceTransaction, event: MouseEvent) {
  menuTrigger = event.currentTarget as HTMLButtonElement
  activeRow.value = row
  actionError.value = ''
  dialog.value = 'menu'
}

function closeDialog() {
  if (saving.value) return
  detailsRequest?.abort()
  detailsRequest = undefined
  loadingDetails.value = false
  if (dialog.value === 'edit' || dialog.value === 'rule-history') return finishEdit()
  dialog.value = null
  menuTrigger?.focus()
}

async function openDetails() {
  if (!activeRow.value || loadingDetails.value) return
  const request = new AbortController()
  detailsRequest = request
  const uuid = activeRow.value.uuid
  actionError.value = ''
  loadingDetails.value = true
  dialog.value = 'details'
  try {
    const row = await getTransaction(uuid, request.signal)
    if (!request.signal.aborted) activeRow.value = row
  } catch {
    if (!request.signal.aborted) actionError.value = 'Nu am putut încărca detaliile tranzacției.'
  } finally {
    if (detailsRequest === request) loadingDetails.value = false
  }
}

async function saveShoppingList(listId: number | null) {
  const row = activeRow.value
  if (saving.value || dialog.value !== 'details' || row?.tx_type !== 'debit') return

  saving.value = true
  try {
    const updated = await updateTransaction(row.uuid, { shopping_list_id: listId })
    if (mounted) return updated
  } finally {
    saving.value = false
  }
}

function openEdit() {
  const row = activeRow.value
  if (!row) return
  actionError.value = ''
  createRule.value = false
  includeHistory.value = false
  editClassificationRecorded = false
  ruleSource.value = originalRuleSource(row)
  draft.value = {
    to: row.to ?? '',
    tx_type: row.tx_type,
    date: row.transaction_date.slice(0, 10),
    amount_ron: row.amount_ron ?? '',
    notes: row.details?.notes ?? '',
    merchant: row.merchant_id ?? null,
    category: row.category_id ?? null,
  }
  dialog.value = 'edit'
}

async function loadCatalog() {
  if (catalog.value || loadingCatalog.value) return
  catalogError.value = ''
  loadingCatalog.value = true
  try {
    catalog.value = await getFinanceCatalog()
  } catch {
    catalogError.value = 'Nu am putut încărca lista de comercianți și categorii.'
  } finally {
    loadingCatalog.value = false
  }
}

const selectedMerchant = computed({
  get: () => draft.value.merchant,
  set: (id: number | null) => {
    draft.value.merchant = id
    const merchant = catalog.value?.merchants.find((item) => item.id === id)
    if (merchant) draft.value.category = merchant.category_id
  },
})

const expenseCategories = computed(
  () =>
    catalog.value?.categories.filter(
      (category) =>
        !category.is_income &&
        (draft.value.tx_type !== 'transfer' || category.expense_group !== 'family'),
    ) ?? [],
)
const incomeCategories = computed(
  () => catalog.value?.categories.filter((category) => category.is_income) ?? [],
)

function changeEditType() {
  if (draft.value.tx_type === 'refund') {
    createRule.value = false
    includeHistory.value = false
  }
  if (draft.value.tx_type === 'credit') return
  const activeCategory = activeRow.value?.category
  const category =
    catalog.value?.categories.find(({ id }) => id === draft.value.category) ??
    (activeCategory?.id === draft.value.category ? activeCategory : null)
  if (
    category?.is_income ||
    (draft.value.tx_type === 'transfer' && category?.expense_group === 'family')
  ) {
    draft.value.category = null
  }
}

function normalizeRuleCounterparty(value: string) {
  const clean = value.replace(/\s+/gu, ' ').trim()
  if (/^\+?[0-9() .-]+$/.test(clean)) {
    const digits = clean.replace(/[^0-9]/g, '')
    const phone = !clean.startsWith('+') && digits.startsWith('00') ? digits.slice(2) : digits
    return /^[0-9]{7,15}$/.test(phone) ? phone : null
  }
  return /\p{L}/u.test(clean) ? clean.toLowerCase() : null
}

function originalRuleSource(row: FinanceTransaction) {
  const details = row.details
  if (details?.direction !== 'incoming' && details?.direction !== 'outgoing') return null

  const original = [
    details.direction === 'incoming' ? details.sender : details.recipient,
    details.counterparty_phone,
    row.provider === 'nexo' && ['Transfer In', 'Transfer Out', 'Top up Crypto'].includes(details.original_type ?? '')
      ? details.description
      : undefined,
  ]
  const candidates = original.flatMap((value) => {
    const key = typeof value === 'string' && Array.from(value).length <= 255
      && normalizeRuleCounterparty(value)
    return key ? [{ key, value }] : []
  })
  const counterparty = candidates[0]?.value
  return counterparty
    ? { provider: row.provider, direction: details.direction, counterparty, keys: candidates.map(({ key }) => key) }
    : null
}

function ruleError(reason: string, error: unknown) {
  if (!(error instanceof ApiError)) return `Tranzacția a fost salvată. ${reason}`
  const details = error.status >= 500
    ? `Eroare de server (HTTP ${error.status}).`
    : Object.values(error.errors).flat().join(' ') || error.message
  return `Tranzacția a fost salvată. ${reason} ${details}`
}

async function savePersonalRule(source: NonNullable<typeof ruleSource.value>, request: AbortController) {
  const { keys, ...identity } = source
  const { tx_type, category: category_id } = draft.value
  const rules = await listFinanceClassificationRules(request.signal).catch((error: unknown) => {
    if (!request.signal.aborted) {
      actionError.value = ruleError('Nu am putut verifica regulile existente.', error)
    }
    return null
  })
  if (!rules || request.signal.aborted) return false
  const matches = rules.filter(
    (rule) => rule.provider === identity.provider && rule.direction === identity.direction
      && keys.includes(rule.counterparty),
  )
  if (matches.some((rule) => rule.tx_type !== tx_type || (rule.category_id ?? null) !== category_id)) {
    actionError.value = 'Tranzacția a fost salvată. Există deja o regulă cu o altă clasificare pentru această contraparte.'
    return false
  }
  if (!matches.length) {
    await createFinanceClassificationRule({ ...identity, tx_type, category_id }, request.signal)
  }
  if (request.signal.aborted) return false
  notifications.success(matches.length ? 'Regula există deja.' : 'Regula a fost salvată.')
  return true
}

function openFinanceMenu(event: MouseEvent) {
  menuTrigger = event.currentTarget as HTMLButtonElement
  dialog.value = 'finance-menu'
}

async function openSimulator(event: MouseEvent) {
  menuTrigger = event.currentTarget as HTMLButtonElement
  dialog.value = 'simulator'
  await nextTick()
  simulatorContent.value
    ?.closest('.modal')
    ?.querySelector<HTMLButtonElement>('.modal-close')
    ?.focus()
}

async function runClassification() {
  if (classifying.value) return
  closeDialog()
  classifying.value = true
  try {
    const result = await classifyTransactions()
    if (result.classified > 0) invalidateFinanceStatistics()
    if (!mounted) return
    notifications.success(
      `Clasificate: ${result.classified}. Rămase neclasificate: ${result.remaining}.`,
    )
    refreshTransactions()
  } catch (error) {
    notifications.apiError(error, 'Nu am putut clasifica tranzacțiile.')
  } finally {
    classifying.value = false
  }
}

function applyRowChange(uuid: string, changed?: FinanceTransaction) {
  const index = transactions.value.findIndex((row) => row.uuid === uuid)
  const previous = transactions.value[index]
  if (!previous) return

  const expenseLedger = transactionMetric.value === 'category_expenses' || transactionMetric.value === 'merchant_expenses'
  const matches =
    changed &&
    changed.transaction_date.startsWith(monthKey.value) &&
    (!typeFilter.value || changed.tx_type === typeFilter.value) &&
    (!providerFilter.value || changed.provider === providerFilter.value) &&
    (!categoryFilter.value || changed.category_id === categoryFilter.value.id) &&
    (!merchantFilter.value || changed.merchant_id === merchantFilter.value.id) &&
    (expenseLedger
      ? changed.amount_ron !== null && (
        changed.tx_type === 'debit' ||
        (changed.tx_type === 'refund' && changed.category_id != null && !changed.category?.is_income) ||
        (changed.tx_type === 'fee' && (merchantFilter.value || changed.category?.expense_group === 'fee'))
      )
      : showFees.value || changed.tx_type !== 'fee')
  if (!matches) {
    transactions.value.splice(index, 1)
  } else {
    transactions.value[index] = changed
    if (changed.transaction_date !== previous.transaction_date) {
      transactions.value.sort(
        (left, right) =>
          right.transaction_date.localeCompare(left.transaction_date) ||
          right.uuid.localeCompare(left.uuid),
      )
    }
  }
  if (nextPage.value && (!matches || changed.transaction_date !== previous.transaction_date)) {
    paginationChanged.value = true
  }
}

function finishEdit(updated = 0) {
  if (updated > 0) {
    invalidateFinanceStatistics()
    notifications.success(`Tranzacții istorice actualizate: ${updated}.`)
  } else if (changedEditMonths.size) {
    invalidateFinanceStatistics(...changedEditMonths)
  }
  if (updated > 0 || editNeedsRelisting) refreshTransactions()
  changedEditMonths.clear()
  editNeedsRelisting = false
  dialog.value = null
  menuTrigger?.focus()
}

async function saveEdit() {
  const row = activeRow.value
  if (!row || saving.value) return
  const fields: TransactionEdit = {}
  const { to, tx_type, date, amount_ron, notes, merchant, category } = draft.value
  if ((to.trim() || null) !== row.to) fields.to = to.trim() || null
  if (tx_type !== row.tx_type) fields.tx_type = tx_type
  if (date !== row.transaction_date.slice(0, 10))
    fields.transaction_date = `${date} ${row.transaction_date.slice(11, 19)}`
  const amountRon = amount_ron.trim().replace(',', '.') || null
  if (amountRon !== row.amount_ron) fields.amount_ron = amountRon
  if ((notes.trim() || null) !== (row.details?.notes ?? null)) fields.notes = notes.trim() || null
  if (merchant !== (row.merchant_id ?? null)) fields.merchant_id = merchant
  if (category !== (row.category_id ?? null) || fields.merchant_id !== undefined)
    fields.category_id = category
  const source = createRule.value && tx_type !== 'refund' ? ruleSource.value : null
  const shouldPreview = source && includeHistory.value
  if (source && !editClassificationRecorded) {
    // The chosen transaction is a manual edit, even when its classification values already match.
    fields.tx_type = tx_type
    fields.category_id = category
  }
  if (!Object.keys(fields).length && !source) return closeDialog()

  actionError.value = ''
  saving.value = true
  try {
    if (Object.keys(fields).length) {
      const updated = await updateTransaction(row.uuid, fields)
      if (!mounted) return
      activeRow.value = updated
      editClassificationRecorded ||= source !== null
      changedEditMonths.add(row.transaction_date.slice(0, 7))
      changedEditMonths.add(updated.transaction_date.slice(0, 7))
      if (
        summaryFilter.value &&
        (row.tx_type !== updated.tx_type ||
          row.category_id !== updated.category_id ||
          row.amount_ron !== updated.amount_ron ||
          row.transaction_date !== updated.transaction_date)
      ) {
        editNeedsRelisting = true
      } else {
        applyRowChange(row.uuid, updated)
      }
    }

    if (source) {
      const request = new AbortController()
      ruleRequest = request
      try {
        if (!(await savePersonalRule(source, request)) || !mounted) return
      } catch (error) {
        if (!request.signal.aborted) {
          actionError.value = error instanceof ApiError && error.status === 409
            ? 'Tranzacția a fost salvată. Există deja o regulă cu o altă clasificare pentru această contraparte.'
            : ruleError('Nu am putut salva regula.', error)
        }
        return
      } finally {
        ruleRequest = undefined
      }
    }

    if (shouldPreview) dialog.value = 'rule-history'
    else finishEdit()
  } catch (error) {
    actionError.value =
      error instanceof ApiError
        ? Object.values(error.errors).flat().join(' ') || error.message
        : 'Nu am putut salva tranzacția.'
  } finally {
    saving.value = false
  }
}

async function confirmDelete() {
  const row = activeRow.value
  if (!row) return
  closeDialog()
  if (
    !(await notifications.confirm({
      title: 'Ștergi tranzacția?',
      message: primaryLabel(row),
      confirmText: 'Șterge',
    })) ||
    !mounted
  )
    return

  try {
    await deleteTransaction(row.uuid)
    invalidateFinanceStatistics(row.transaction_date.slice(0, 7))
    applyRowChange(row.uuid)
  } catch (error) {
    notifications.apiError(error, 'Nu am putut șterge tranzacția.')
  }
}

async function openImport() {
  file.value = null
  summary.value = null
  importError.value = ''
  importOpen.value = true
  await nextTick()
  providerInput.value?.focus()
}

function closeImport() {
  if (importing.value) return
  importOpen.value = false
  importButton.value?.focus()
}

function chooseFile(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0] ?? null
  summary.value = null
  importError.value = ''
}

async function submitImport() {
  if (importing.value || !file.value) return
  importing.value = true
  summary.value = null
  importError.value = ''

  try {
    const result = await importTransactions(provider.value, file.value)
    if (result.imported > 0) invalidateFinanceStatistics()
    if (!mounted) return
    summary.value = result
    if (result.latest_imported_month) {
      month.value = new Date(`${result.latest_imported_month}-01T00:00:00Z`)
    }
    if (result.imported > 0 || result.duplicates > 0) refreshTransactions()
  } catch (error) {
    importError.value =
      error instanceof ApiError
        ? Object.values(error.errors).flat().join(' ') || error.message
        : 'Importul nu a putut fi finalizat.'
  } finally {
    importing.value = false
  }
}

function transactionSign(transaction: FinanceTransaction): string {
  if (transaction.tx_type === 'debit' || transaction.tx_type === 'fee') return '−'
  if (transaction.tx_type === 'credit' || transaction.tx_type === 'refund') return '+'
  if (transaction.details?.direction === 'outgoing') return '−'
  if (transaction.details?.direction === 'incoming') return '+'
  return ''
}

function amountLabel(transaction: FinanceTransaction): string {
  const { amount_ron: amountRon, amount, currency, provider } = transaction
  if (amountRon === null && provider === 'ing') return '—'
  const [whole = '0', fraction = ''] = (amountRon ?? amount).split('.')
  const decimals = amountRon === null ? fraction.replace(/0+$/, '') : fraction.padEnd(2, '0')
  const formatted = numberFormat.format(BigInt(whole)) + (decimals ? `,${decimals}` : '')
  return `${transactionSign(transaction)}${formatted} ${amountRon === null ? currency : 'RON'}`
}

function primaryLabel(transaction: FinanceTransaction): string {
  return (
    transaction.merchant?.name ||
    transaction.to ||
    transaction.details?.merchant ||
    transaction.details?.recipient ||
    transaction.details?.sender ||
    typeLabels[transaction.tx_type]
  )
}

function secondaryLabel(transaction: FinanceTransaction): string {
  return (
    transaction.category?.name ||
    transaction.details?.original_type ||
    transaction.details?.description ||
    typeLabels[transaction.tx_type]
  )
}

onBeforeUnmount(() => {
  ruleRequest?.abort()
  if (changedEditMonths.size) statistics.invalidate(...changedEditMonths)
  mounted = false
  listing?.abort()
  detailsRequest?.abort()
})
</script>

<template>
  <section class="finance">
    <header class="finance__header finance__header--main">
      <h1>Finance</h1>
      <FinanceMonthNavigator :month="month" @change="changeMonth" />
      <div class="finance__header-actions">
        <button
          class="finance__icon-button finance__simulator-button"
          type="button"
          aria-label="Simulator"
          aria-haspopup="dialog"
          @click="openSimulator"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="3" width="14" height="18" rx="2" />
            <path d="M8 7h8m-8 5h1m6 0h1m-8 4h1m6 0h1" />
          </svg>
        </button>
        <button
          ref="importButton"
          class="finance__icon-button finance__import-button"
          type="button"
          aria-label="Importă extras"
          aria-haspopup="dialog"
          @click="openImport"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5" />
          </svg>
        </button>
        <button
          class="finance__icon-button"
          type="button"
          aria-label="Opțiuni Finance"
          aria-haspopup="dialog"
          :disabled="classifying"
          @click="openFinanceMenu"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01m7 0h.01m7 0h.01" /></svg>
        </button>
      </div>
    </header>

    <nav class="finance__tabs" aria-label="Secțiuni Finance">
      <button
        v-for="item in tabs"
        :key="item.id"
        type="button"
        :aria-pressed="tab === item.id"
        @click="selectTab(item.id)"
      >
        {{ item.label }}
      </button>
    </nav>

    <FinanceOverview
      v-if="tab === 'overview'"
      :month="monthKey"
      @category="openTransactions"
      @summary="openTransactions(null, null, $event)"
    />
    <template v-else-if="tab === 'transactions'">
      <div
        v-if="!summaryFilter"
        class="finance__filters"
        role="group"
        aria-label="Filtre tranzacții"
      >
        <select v-model="typeFilter" aria-label="Tipul tranzacției" @change="loadPage()">
          <option value="">Toate tipurile</option>
          <option value="debit">Cheltuieli</option>
          <option value="credit">Venituri</option>
          <option value="refund">Retururi</option>
          <option value="transfer">Transferuri</option>
          <option value="exchange">Schimburi</option>
        </select>
        <select v-model="providerFilter" aria-label="Furnizor" @change="loadPage()">
          <option value="">Toți furnizorii</option>
          <option value="ing">ING</option>
          <option value="nexo">Nexo</option>
        </select>
        <label><input v-model="showFees" type="checkbox" @change="loadPage()" /> Comisioane</label>
      </div>
      <button
        v-if="categoryFilter"
        type="button"
        class="finance__action finance__category-filter"
        :aria-label="`Elimină filtrul ${categoryFilter.name}`"
        @click="clearCategoryFilter"
      >
        {{ categoryFilter.name }} <span aria-hidden="true">×</span>
      </button>
      <button
        v-if="merchantFilter"
        type="button"
        class="finance__action finance__merchant-filter"
        :aria-label="`Elimină filtrul ${merchantFilter.name}`"
        @click="clearMerchantFilter"
      >
        {{ merchantFilter.name }} <span aria-hidden="true">×</span>
      </button>
      <button
        v-if="summaryFilter"
        type="button"
        class="finance__action finance__summary-filter"
        :aria-label="`Elimină filtrul ${summaryFilter.name}`"
        @click="clearSummaryFilter"
      >
        {{ summaryFilter.name }} <span aria-hidden="true">×</span>
      </button>

      <div :aria-busy="loading">
        <section v-for="[date, rows] in groups" :key="date" class="finance__group">
          <h2>
            <time :datetime="date">{{ dayFormat.format(new Date(date)) }}</time>
          </h2>
          <ul>
            <li
              v-for="transaction in rows"
              :key="transaction.uuid"
              class="finance__row"
              :data-type="transaction.tx_type"
            >
              <span
                class="finance__transaction-icon"
                aria-hidden="true"
                :style="{ '--category-tone': transaction.category?.color }"
              >
                <img
                  v-if="transaction.merchant?.logo_url"
                  :src="transaction.merchant.logo_url"
                  alt=""
                  loading="lazy"
                />
                <svg v-else viewBox="0 0 24 24">
                  <path
                    :d="
                      categoryIcons[transaction.category?.icon ?? ''] ||
                      typeIcons[transaction.tx_type]
                    "
                  />
                </svg>
              </span>
              <span class="finance__description">
                <span class="finance__merchant">{{ primaryLabel(transaction) }}</span>
                <span
                  v-if="secondaryLabel(transaction) !== primaryLabel(transaction)"
                  class="finance__detail"
                >
                  {{ secondaryLabel(transaction) }}
                </span>
              </span>
              <span class="finance__total">
                <span
                  class="finance__amount"
                  :aria-label="
                    transaction.amount_ron === null && transaction.provider === 'ing'
                      ? 'Sumă indisponibilă în RON'
                      : undefined
                  "
                  >{{ amountLabel(transaction) }}</span
                >
                <span class="finance__provider" :data-provider="transaction.provider">{{
                  transaction.provider === 'ing' ? 'ING' : 'Nexo'
                }}</span>
              </span>
              <button
                type="button"
                class="finance__row-action"
                aria-label="Acțiuni tranzacție"
                aria-haspopup="dialog"
                @click="openMenu(transaction, $event)"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="5" r="1.7" />
                  <circle cx="12" cy="12" r="1.7" />
                  <circle cx="12" cy="19" r="1.7" />
                </svg>
              </button>
            </li>
          </ul>
        </section>

        <p v-if="loading && !transactions.length" class="finance__status" role="status">
          Se încarcă…
        </p>
        <p v-else-if="!loading && !listError && !transactions.length" class="finance__status">
          Nicio tranzacție în această lună.
        </p>
        <div v-if="listError" class="finance__status finance__status--error">
          <p role="alert">{{ listError }}</p>
          <button class="finance__action" type="button" @click="loadPage(nextPage ?? 1)">
            Încearcă din nou
          </button>
        </div>
        <button
          v-else-if="nextPage"
          class="finance__action finance__more"
          type="button"
          :disabled="loading"
          @click="loadNextPage"
        >
          {{
            loading ? 'Se încarcă…' : paginationChanged ? 'Reîncarcă lista' : 'Încarcă mai multe'
          }}
        </button>
      </div>
    </template>
    <div v-if="statisticsOpened" v-show="tab === 'statistics'" class="finance__statistics">
      <FinanceStatistics
        :month="monthKey"
        :active="tab === 'statistics'"
        @month-transactions="openMonthTransactions"
        @category-transactions="openTransactions"
        @merchant-transactions="openTransactions(null, $event)"
      />
    </div>
    <FinanceHistoryView
      v-if="historyOpened"
      v-show="tab === 'history'"
      :selected-month="monthKey"
      :history="historyEntry"
      @retry="retryHistory()"
    />

    <AppModal :model-value="dialog !== null" :title="dialogTitle" @update:model-value="closeDialog">
      <div
        v-if="dialog === 'simulator'"
        ref="simulatorContent"
        class="finance-dialog finance-simulator"
      >
        <FinanceSimulator
          v-model:name="simulatorObjective.name"
          v-model:amount="simulatorObjective.amount"
          v-model:currency="simulatorObjective.currency"
          v-model:duration="simulatorObjective.duration"
          v-model:start-month="simulatorObjective.startMonth"
          v-model:budget="simulatorBudget"
          :history="referenceEntry"
          :selected-month="monthKey"
          @retry-history="retryHistory(true)"
        />
      </div>
      <div v-else-if="dialog === 'finance-menu'" class="finance-dialog finance-dialog__menu">
        <button type="button" class="finance__action" @click="runClassification">
          Clasifică tranzacțiile
        </button>
        <button type="button" class="finance__action" @click="dialog = 'rule-history'">
          Aplică regulile de clasificare
        </button>
      </div>
      <div v-else-if="dialog === 'menu'" class="finance-dialog finance-dialog__menu">
        <button type="button" class="finance__action" @click="openDetails">Vezi detalii</button>
        <button type="button" class="finance__action" @click="openEdit">Editează</button>
        <button type="button" class="finance__action finance-dialog__delete" @click="confirmDelete">
          Șterge
        </button>
      </div>
      <div
        v-else-if="dialog === 'details'"
        class="finance-dialog finance-dialog--transaction-details"
      >
        <p v-if="loadingDetails" role="status">Se încarcă…</p>
        <p v-else-if="actionError" role="alert">{{ actionError }}</p>
        <FinanceTransactionDetails
          v-else-if="activeRow"
          :transaction="activeRow"
          :type-label="typeLabels[activeRow.tx_type]"
          :sign="transactionSign(activeRow)"
          :icon-path="categoryIcons[activeRow.category?.icon ?? ''] || typeIcons[activeRow.tx_type]"
          :save-shopping-list="saveShoppingList"
        />
      </div>
      <FinanceRuleHistoryPreview
        v-else-if="dialog === 'rule-history'"
        @busy="saving = $event"
        @applied="finishEdit"
        @cancel="closeDialog"
      />
      <form
        v-else-if="dialog === 'edit'"
        class="finance-dialog finance-dialog__form"
        @submit.prevent="saveEdit"
      >
        <label>Destinatar<input v-model="draft.to" maxlength="255" :disabled="saving" /></label>
        <template v-if="catalog">
          <label
            >Comerciant
            <select v-model="selectedMerchant" :disabled="saving">
              <option :value="null">Fără comerciant</option>
              <option v-for="merchant in catalog.merchants" :key="merchant.id" :value="merchant.id">
                {{ merchant.name }}
              </option>
            </select>
          </label>
          <label
            >Categorie
            <select v-model="draft.category" :disabled="saving">
              <option :value="null">Fără categorie</option>
              <option v-for="category in expenseCategories" :key="category.id" :value="category.id">
                {{ category.name }}
              </option>
              <optgroup
                v-if="draft.tx_type === 'credit' && incomeCategories.length"
                label="Categorii de venit"
              >
                <option
                  v-for="category in incomeCategories"
                  :key="category.id"
                  :value="category.id"
                >
                  {{ category.name }}
                </option>
              </optgroup>
            </select>
          </label>
        </template>
        <p v-else-if="loadingCatalog" role="status">
          Se încarcă lista de comercianți și categorii…
        </p>
        <div v-else-if="catalogError">
          <p role="alert">{{ catalogError }}</p>
          <button type="button" class="finance__action" @click="loadCatalog">
            Încearcă din nou
          </button>
        </div>
        <button
          v-else
          type="button"
          class="finance__action finance-dialog__catalog"
          :disabled="saving"
          @click="loadCatalog"
        >
          Alege comerciantul sau categoria
        </button>
        <label
          >Tip
          <select v-model="draft.tx_type" :disabled="saving" @change="changeEditType">
            <option v-for="(label, value) in typeLabels" :key="value" :value="value">
              {{
                value === 'transfer' && activeRow?.provider === 'ing'
                  ? 'Transfer între conturile proprii'
                  : label
              }}
            </option>
          </select>
        </label>
        <div v-if="draft.tx_type !== 'refund'" class="finance-dialog__rules">
          <label>
            <input
              v-model="createRule"
              type="checkbox"
              :disabled="saving || !ruleSource"
              @change="!createRule && (includeHistory = false)"
            />
            Aplică automat această clasificare pe viitor
          </label>
          <small v-if="!ruleSource">Extrasul nu conține o contraparte și o direcție pentru regulă.</small>
          <label v-if="createRule">
            <input v-model="includeHistory" type="checkbox" :disabled="saving" />
            Aplică și tranzacțiilor istorice
          </label>
        </div>
        <label
          >Dată (UTC)<input v-model="draft.date" type="date" required :disabled="saving"
        /></label>
        <label
          >Sumă în RON<input v-model="draft.amount_ron" inputmode="decimal" :disabled="saving"
        /></label>
        <label
          >Note<textarea
            v-model="draft.notes"
            rows="2"
            maxlength="2000"
            :disabled="saving"
          ></textarea>
        </label>
        <p v-if="actionError" role="alert">{{ actionError }}</p>
        <button type="submit" class="finance__action finance-import__submit" :disabled="saving">
          Salvează
        </button>
      </form>
    </AppModal>

    <AppModal :model-value="importOpen" title="Importă extras" @update:model-value="closeImport">
      <form class="finance-import" @submit.prevent="submitImport">
        <label>
          Furnizor
          <select ref="providerInput" v-model="provider" :disabled="importing">
            <option value="ing">ING</option>
            <option value="nexo">Nexo</option>
          </select>
        </label>
        <label>
          Fișier CSV
          <input type="file" accept=".csv,text/csv" :disabled="importing" @change="chooseFile" />
        </label>
        <div v-if="summary" class="finance-import__result" role="status">
          <p>
            Importate: {{ summary.imported }} · Duplicate: {{ summary.duplicates }} · Erori:
            {{ summary.errors.length }}
          </p>
          <p v-if="summary.consolidated !== undefined">
            Înregistrări tehnice consolidate: {{ summary.consolidated }}
          </p>
          <p v-if="summary.missing_conversions?.length">
            Fără conversie în RON: {{ summary.missing_conversions.length }}. Sumele rămân în moneda
            originală.
          </p>
          <details v-if="summary.rejected?.length">
            <summary>Tranzacții respinse: {{ summary.rejected.length }}</summary>
            <ul>
              <li v-for="message in summary.rejected" :key="message">{{ message }}</li>
            </ul>
          </details>
          <details v-if="summary.pending?.length">
            <summary>Tranzacții în așteptare: {{ summary.pending.length }}</summary>
            <ul>
              <li v-for="message in summary.pending" :key="message">{{ message }}</li>
            </ul>
          </details>
          <details v-if="summary.unsupported?.length">
            <summary>Înregistrări neacceptate: {{ summary.unsupported.length }}</summary>
            <ul>
              <li v-for="message in summary.unsupported" :key="message">{{ message }}</li>
            </ul>
          </details>
          <ul v-if="summary.errors.length">
            <li v-for="(error, index) in summary.errors" :key="index">{{ error }}</li>
          </ul>
        </div>
        <p v-if="importError" class="finance-import__error" role="alert">{{ importError }}</p>
        <button
          class="finance__action finance-import__submit"
          type="submit"
          :disabled="!file || importing"
        >
          {{ importing ? 'Se importă…' : 'Importă' }}
        </button>
      </form>
    </AppModal>
  </section>
</template>

<style scoped src="./finance.css"></style>
