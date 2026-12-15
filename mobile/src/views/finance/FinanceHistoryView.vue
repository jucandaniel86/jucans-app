<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { FinanceStatisticsSummary } from '@/services/financeApi'
import FinanceHistoryAnalytics from './FinanceHistoryAnalytics.vue'
import FinanceMonthNavigator from './FinanceMonthNavigator.vue'
import { financeMonth } from './financeMonth'
import { formatRon, toCents } from './financeMoney'
import { useFinanceHistory, type HistoryEntry } from './useFinanceHistory'

const props = withDefaults(
  defineProps<{
    initialMonth?: string
    selectedMonth?: string
    active?: boolean
    revision?: number
    history?: HistoryEntry
  }>(),
  { active: true },
)
const month = ref(financeMonth(props.initialMonth))
const monthKey = computed(() => props.selectedMonth ?? month.value.toISOString().slice(0, 7))
const embedded = computed(() => props.selectedMonth !== undefined)
const returnMonth = monthKey.value
const historyPage = ref<HTMLElement | null>(null)
const activeTab = ref<'analysis' | 'monthly'>('analysis')
const period = ref(3)
const stickyTop = ref(0)
let appHeader: HTMLElement | null = null
let headerObserver: ResizeObserver | undefined
const emit = defineEmits<{ retry: [] }>()
const standalone = useFinanceHistory({
  month: () => monthKey.value,
  active: () => props.history === undefined && props.active,
  revision: () => props.revision,
})
const entry = computed(() => props.history ?? standalone.entry.value)

function retry() {
  if (props.history) emit('retry')
  else standalone.retry()
}

const monthFormat = new Intl.DateTimeFormat('ro-RO', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const metrics = [
  { key: 'income', label: 'Venituri înregistrate' },
  { key: 'living_expenses', label: 'Cheltuieli de trai' },
  { key: 'total_outflow', label: 'Total ieșiri' },
  { key: 'early_loan_repayments', label: 'Rambursări anticipate' },
  { key: 'monthly_surplus', label: 'Surplus lunar', signed: true },
  { key: 'saving_capacity', label: 'Capacitate de economisire', signed: true },
] as const satisfies readonly {
  key: keyof FinanceStatisticsSummary
  label: string
  signed?: boolean
}[]

const months = computed(() => {
  if (entry.value.status !== 'ready') return []

  return [...entry.value.data.months]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((item) => ({
      ...item,
      label: monthFormat.format(financeMonth(item.month)),
      values: item.has_transactions
        ? metrics.map((metric) => {
            const cents = toCents(item.summary[metric.key])
            const tone =
              'signed' in metric ? (cents > 0n ? 'positive' : cents < 0n ? 'negative' : '') : ''
            return { key: metric.key, label: metric.label, amount: formatRon(cents), tone }
          })
        : [],
    }))
})

function changeMonth(offset: number) {
  month.value = new Date(
    Date.UTC(month.value.getUTCFullYear(), month.value.getUTCMonth() + offset, 1),
  )
}

function measureHeader() {
  stickyTop.value = appHeader?.getBoundingClientRect().height ?? 0
}

onMounted(() => {
  appHeader =
    historyPage.value?.closest('.app-layout__page')?.querySelector<HTMLElement>('.app-header') ??
    null
  measureHeader()
  window.addEventListener('resize', measureHeader)
  if (appHeader && typeof ResizeObserver !== 'undefined') {
    headerObserver = new ResizeObserver(measureHeader)
    headerObserver.observe(appHeader)
  }
})

onUnmounted(() => {
  window.removeEventListener('resize', measureHeader)
  headerObserver?.disconnect()
})
</script>

<template>
  <section ref="historyPage" class="finance-history" :class="{ finance: !embedded }">
    <header v-if="!embedded" class="finance__header finance-history__header">
      <RouterLink
        class="finance__icon-button"
        :to="{ name: 'finance', query: { month: returnMonth } }"
        aria-label="Înapoi la Finance"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
      </RouterLink>
      <h1>Istoric Finance</h1>
      <FinanceMonthNavigator :month="month" @change="changeMonth" />
    </header>

    <nav
      class="finance-section-tabs"
      aria-label="Secțiuni istoric Finance"
      :style="{ top: `${stickyTop}px` }"
    >
      <button
        type="button"
        :aria-pressed="activeTab === 'analysis'"
        aria-controls="finance-history-content"
        @click="activeTab = 'analysis'"
      >
        Analiză
      </button>
      <button
        type="button"
        :aria-pressed="activeTab === 'monthly'"
        aria-controls="finance-history-content"
        @click="activeTab = 'monthly'"
      >
        Istoric lunar
      </button>
    </nav>

    <div id="finance-history-content">
      <p v-if="entry.status === 'loading'" class="finance__status" role="status">Se încarcă…</p>
      <div v-else-if="entry.status === 'error'" class="finance__status finance__status--error">
        <p role="alert">Nu am putut încărca istoricul Finance.</p>
        <button class="finance__action" type="button" @click="retry">Încearcă din nou</button>
      </div>
      <p v-else-if="!months.length" class="finance__status">
        Nu există date disponibile în istoric.
      </p>
      <FinanceHistoryAnalytics
        v-else-if="activeTab === 'analysis'"
        v-model:period="period"
        :months="entry.data.months"
        :selected-month="monthKey"
      />
      <template v-else>
        <p v-if="!months.some((item) => item.has_transactions)" class="finance__status">
          Nu există tranzacții în perioada selectată.
        </p>
        <ol class="finance-history__months">
          <li v-for="item in months" :key="item.month" class="finance-history__card">
            <div class="finance-history__month-heading">
              <h2>
                <time :datetime="item.month">{{ item.label }}</time>
              </h2>
              <span v-if="item.is_incomplete">Lună incompletă</span>
            </div>
            <p v-if="!item.has_transactions" class="finance-history__no-data">
              Fără tranzacții înregistrate
            </p>
            <dl v-else class="finance-history__metrics">
              <div v-for="value in item.values" :key="value.key" :data-metric="value.key">
                <dt>{{ value.label }}</dt>
                <dd :data-tone="value.tone || undefined">{{ value.amount }}</dd>
              </div>
            </dl>
          </li>
        </ol>
      </template>
    </div>
  </section>
</template>

<style scoped src="./finance.css"></style>
<style scoped src="./financeSectionTabs.css"></style>
<style scoped>
.finance-history__header {
  grid-template-columns: auto minmax(0, 1fr) auto;
  margin-bottom: 6px;
}

.finance-history__months {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-history__card {
  min-width: 0;
  padding: 8px;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  font-size: 11px;
}

.finance-history__month-heading {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 2px 8px;
}

.finance-history__month-heading h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.finance-history__month-heading span,
.finance-history__no-data,
.finance-history__metrics dt {
  color: var(--finance-muted);
}

.finance-history__no-data {
  margin: 3px 0 0;
}

.finance-history__metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 8px;
  margin: 5px 0 0;
}

.finance-history__metrics dd {
  margin: 1px 0 0;
  font-size: 13px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.finance-history__metrics [data-tone='positive'] {
  color: var(--finance-credit);
}

.finance-history__metrics [data-tone='negative'] {
  color: var(--finance-negative);
}
</style>
