<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import DonutChart from '@/components/charts/DonutChart.vue'
import type {
  FinanceStatisticsCategory,
  FinanceStatisticsSummary,
  FinanceSummaryMetric,
} from '@/services/financeApi'
import { useFinanceStatisticsStore } from '@/stores/financeStatistics'
import { categoryIcons } from './categoryIcons'

const props = defineProps<{ month: string }>()
const emit = defineEmits<{
  category: [category: FinanceStatisticsCategory]
  summary: [metric: { key: FinanceSummaryMetric; name: string }]
}>()
const statistics = useFinanceStatisticsStore()
const entry = computed(() => statistics.entries.get(props.month))
watchEffect(() => {
  if (!entry.value) void statistics.load(props.month)
})

const totals: { key: keyof FinanceStatisticsSummary; name: string }[] = [
  { key: 'income', name: 'Venituri înregistrate' },
  { key: 'loan_repayments', name: 'Rambursări credite' },
  { key: 'taxes', name: 'Taxe și impozite' },
  { key: 'family_transfers', name: 'Transferuri familie' },
  { key: 'bank_fees', name: 'Comisioane bancare' },
  { key: 'unclassified_expenses', name: 'Cheltuieli neclasificate' },
  { key: 'total_expenses', name: 'Total cheltuieli' },
  { key: 'total_outflow', name: 'Total ieșiri' },
  { key: 'net_cash_flow', name: 'Flux net de numerar' },
]
const data = computed(() => (entry.value?.status === 'ready' ? entry.value.data : undefined))
const quality = computed(() => data.value?.data_quality)
const transactionCount = computed(() =>
  Object.values(quality.value?.transactions_by_provider ?? {}).reduce(
    (sum, count) => sum + count,
    0,
  ),
)
const missingCount = computed(
  () =>
    quality.value?.missing_amount_ron.reduce((sum, group) => sum + group.transaction_count, 0) ?? 0,
)
const unclassified = computed(() => quality.value?.unclassified_debits)
const categories = computed(
  () => data.value?.categories.filter((category) => category.expense_group === 'living') ?? [],
)
const formatInteger = new Intl.NumberFormat('ro-RO')

function decimal(value: string) {
  const negative = value.startsWith('-')
  const [whole = '0', fraction = '00'] = (negative ? value.slice(1) : value).split('.')
  return `${negative ? '−' : ''}${formatInteger.format(BigInt(whole))},${fraction}`
}

const segments = computed(() =>
  categories.value.flatMap((category) => {
    const weight = Number(category.amount_ron)
    if (!Number.isFinite(weight) || weight <= 0) return []
    return [
      {
        id: category.id,
        value: weight,
        color: category.color,
        label: `${category.name}: ${decimal(category.amount_ron)} RON`,
      },
    ]
  }),
)

function select(id: string | number) {
  const category = categories.value.find((item) => item.id === id)
  if (category) emit('category', category)
}

function percentageChange(value: string | null) {
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return null
  if (/^-?0+(?:\.0+)?$/.test(value)) {
    return { direction: 'unchanged', arrow: '', label: `${decimal(value.replace(/^-/, ''))}%` }
  }
  return value.startsWith('-')
    ? { direction: 'decrease', arrow: '↓', label: `${decimal(value)}%` }
    : { direction: 'increase', arrow: '↑', label: `+${decimal(value)}%` }
}

const livingExpensesChange = computed(() => {
  const current = data.value?.summary.living_expenses
  const previous = data.value?.previous_month?.living_expenses
  const money = /^\d+\.\d{2}$/
  if (!current || !previous || !money.test(current) || !money.test(previous)) return null

  const previousCents = BigInt(previous.replace('.', ''))
  if (previousCents === 0n) return null

  const delta = BigInt(current.replace('.', '')) - previousCents
  const magnitude = delta < 0n ? -delta : delta
  // Round to hundredths of a percent, matching the category calculations.
  const rounded = (magnitude * 10_000n + previousCents / 2n) / previousCents
  const digits = rounded.toString().padStart(3, '0')
  return percentageChange(`${delta < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`)
})

const categoryRows = computed(() =>
  categories.value.map((category) => ({
    category,
    change: percentageChange(category.percentage_change),
  })),
)
</script>

<template>
  <div class="finance-overview">
    <p v-if="!entry || entry.status === 'loading'" class="finance__status" role="status">
      Se încarcă…
    </p>
    <div v-else-if="entry.status === 'error'" class="finance__status finance__status--error">
      <p role="alert">Nu am putut încărca sumarul Finance.</p>
      <button class="finance__action" type="button" @click="statistics.retry(month)">
        Încearcă din nou
      </button>
    </div>
    <template v-else-if="data">
      <p v-if="!transactionCount" class="finance__status">
        Nu există tranzacții înregistrate în această lună.
      </p>
      <p v-else-if="transactionCount === missingCount" class="finance__status">
        Nu există sume în RON pentru această lună.
      </p>
      <template v-else>
        <button
          class="finance-overview__primary"
          type="button"
          @click="emit('summary', { key: 'living_expenses', name: 'Cheltuieli de trai' })"
        >
          <span>Cheltuieli de trai</span>
          <strong>{{ decimal(data.summary.living_expenses) }} RON</strong>
          <span v-if="livingExpensesChange" class="finance-overview__primary-comparison">
            <span
              class="finance-overview__change"
              :class="`finance-overview__change--${livingExpensesChange.direction}`"
            >
              <span v-if="livingExpensesChange.arrow" aria-hidden="true">{{
                livingExpensesChange.arrow
              }}</span>
              {{ livingExpensesChange.label }}
            </span>
            <small>vs. luna trecută</small>
          </span>
          <span class="finance-overview__chevron" aria-hidden="true">›</span>
        </button>
        <dl class="finance-overview__totals">
          <div
            v-for="total in totals"
            :key="total.key"
            :class="{ 'finance-overview__total--interactive': total.key !== 'net_cash_flow' }"
          >
            <dt>
              <button
                v-if="total.key !== 'net_cash_flow'"
                type="button"
                @click="emit('summary', { key: total.key, name: total.name })"
              >
                {{ total.name }}
                <span class="finance-overview__chevron" aria-hidden="true">›</span>
              </button>
              <template v-else>{{ total.name }}</template>
            </dt>
            <dd>{{ decimal(data.summary[total.key]) }} RON</dd>
          </div>
        </dl>
        <section
          v-if="categories.length"
          class="finance-overview__distribution"
          aria-label="Distribuția cheltuielilor de trai"
        >
          <h2>Distribuția cheltuielilor de trai</h2>
          <div
            class="finance-overview__breakdown"
            :class="{ 'finance-overview__breakdown--chart': segments.length }"
          >
            <div v-if="segments.length" class="finance-overview__donut">
              <DonutChart :segments="segments" interactive @select="select" />
              <div class="finance-overview__donut-total" aria-hidden="true">
                <span>Total</span>
                <strong>{{ decimal(data.summary.living_expenses) }}</strong>
                <span>RON</span>
              </div>
            </div>
            <ul>
              <li v-for="{ category, change } in categoryRows" :key="category.id">
                <button
                  class="finance-overview__category"
                  type="button"
                  @click="emit('category', category)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" :style="{ color: category.color }">
                    <path :d="categoryIcons[category.icon] ?? categoryIcons.tag" />
                  </svg>
                  <span>{{ category.name }}</span>
                  <strong>{{ decimal(category.amount_ron) }} RON</strong>
                  <small>{{ decimal(category.percentage_within_group) }}%</small>
                  <small
                    v-if="change || Number(category.previous_month_amount_ron) > 0"
                    class="finance-overview__comparison"
                  >
                    Luna anterioară: {{ decimal(category.previous_month_amount_ron) }} RON
                    <template v-if="change">
                      ·
                      <span
                        class="finance-overview__change"
                        :class="`finance-overview__change--${change.direction}`"
                      >
                        <span v-if="change.arrow" aria-hidden="true">{{ change.arrow }}</span>
                        {{ change.label }}
                      </span>
                    </template>
                  </small>
                </button>
              </li>
            </ul>
          </div>
        </section>
      </template>
      <div
        v-if="unclassified?.transaction_count || missingCount"
        class="finance-overview__quality"
        role="status"
      >
        <p v-if="unclassified?.transaction_count">
          Debite neclasificate: {{ unclassified.transaction_count }} ·
          {{ decimal(unclassified.amount_ron) }} RON înregistrați
        </p>
        <p v-if="missingCount">Tranzacții fără conversie în RON: {{ missingCount }}.</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.finance__status {
  margin: 12px 0;
  font-size: 12px;
  text-align: center;
}

.finance__status--error button {
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  color: var(--finance-text);
  cursor: pointer;
}

.finance-overview__primary,
.finance-overview__totals > div {
  display: grid;
  gap: 2px;
}

.finance-overview__primary {
  position: relative;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto;
  padding: 8px 24px 8px 8px;
  border: 0;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  color: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.finance-overview__primary > span,
.finance-overview__primary > strong {
  grid-column: 1;
}

.finance-overview__primary > strong {
  font-size: 22px;
  font-weight: 600;
}

.finance-overview__primary > .finance-overview__primary-comparison {
  display: grid;
  grid-area: 1 / 2 / span 2;
  align-self: center;
  color: var(--finance-muted);
  text-align: right;
}

.finance-overview__totals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 12px;
  margin: 4px 0 0;
  font-size: 11px;
}

.finance-overview__totals > div {
  padding: 5px 0;
  border-bottom: 1px solid var(--finance-separator);
}

.finance-overview__totals > .finance-overview__total--interactive {
  position: relative;
  padding-right: 14px;
}

.finance-overview__totals button {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.finance-overview__totals button::before {
  position: absolute;
  inset: 0;
  content: '';
}

.finance-overview__chevron {
  position: absolute;
  top: 50%;
  right: 2px;
  color: var(--finance-muted);
  font-size: 15px;
  line-height: 1;
  transform: translateY(-50%);
}

.finance-overview__primary > .finance-overview__chevron {
  right: 8px;
}

.finance-overview__totals dt,
.finance-overview__category small,
.finance-overview__quality {
  color: var(--finance-muted);
}

.finance-overview__totals dd {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.finance-overview__distribution {
  margin-top: 12px;
}

.finance-overview__distribution h2 {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
}

.finance-overview__breakdown {
  display: grid;
  gap: 4px 12px;
}

.finance-overview__donut {
  position: relative;
  width: 112px;
  max-width: 100%;
  justify-self: center;
  align-self: start;
}

.finance-overview__donut > svg {
  display: block;
  width: 100%;
}

.finance-overview__donut-total {
  position: absolute;
  inset: 0 25%;
  display: grid;
  align-content: center;
  gap: 1px;
  color: var(--finance-muted);
  font-size: 9px;
  line-height: 1.1;
  text-align: center;
  pointer-events: none;
}

.finance-overview__donut-total strong {
  color: var(--finance-text);
  font-size: 11px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.finance-overview__breakdown ul {
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-overview__category {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 2px 6px;
  width: 100%;
  min-height: 44px;
  padding: 3px 0;
  border: 0;
  border-bottom: 1px solid var(--finance-separator);
  background: transparent;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.finance-overview__category svg {
  width: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linejoin: round;
}

.finance-overview__category span,
.finance-overview__category strong {
  overflow-wrap: anywhere;
}

.finance-overview__category strong {
  font-weight: 500;
}

.finance-overview__comparison {
  grid-column: 2 / -1;
}

.finance-overview__change {
  white-space: nowrap;
}

.finance-overview__change--increase {
  color: #b42318;
}

.finance-overview__change--decrease {
  color: var(--finance-credit);
}

@media (prefers-color-scheme: dark) {
  .finance-overview__change--increase {
    color: #ff938b;
  }
}

.finance-overview__quality {
  display: grid;
  gap: 4px;
  margin-top: 8px;
  font-size: 11px;
}

.finance-overview__quality p {
  margin: 0;
}

@media (min-width: 480px) {
  .finance-overview__breakdown--chart {
    grid-template-columns: 112px minmax(0, 1fr);
  }
}
</style>
