<script setup lang="ts">
import { computed, useId } from 'vue'
import type { FinanceStatistics, FinanceStatisticsCategory } from '@/services/financeApi'
import { formatRon, toCents } from './financeMoney'

const props = defineProps<{ month: string; statistics: FinanceStatistics | undefined }>()
const emit = defineEmits<{ category: [category: Pick<FinanceStatisticsCategory, 'id' | 'name'>] }>()
const titleId = useId()
const monthFormat = new Intl.DateTimeFormat('ro-RO', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const today = new Date()
const currentMonth = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1))
  .toISOString()
  .slice(0, 7)
const selectedDate = computed(() => new Date(`${props.month}-01T00:00:00Z`))
const previousDate = computed(
  () =>
    new Date(
      Date.UTC(selectedDate.value.getUTCFullYear(), selectedDate.value.getUTCMonth() - 1, 1),
    ),
)

function parseAmount(amount: string | null | undefined) {
  return amount != null && /^-?\d+(?:\.\d{1,2})?$/.test(amount) ? toCents(amount) : null
}

const rows = computed(() => {
  if (!props.statistics) return []

  const { categories, summary, previous_month, monthly_trend, data_quality } = props.statistics
  const prior = monthly_trend?.find(
    ({ month }) => month === previousDate.value.toISOString().slice(0, 7),
  )
  // The API zero-fills an empty prior month. Look for activity before comparing to zero.
  const hasPrevious = Boolean(
    prior?.categories?.some(({ transaction_count }) => transaction_count > 0) ||
    Object.values(prior?.summary ?? previous_month ?? {}).some(
      (amount) => (parseAmount(amount) ?? 0n) !== 0n,
    ) ||
    categories.some(
      ({ previous_month_amount_ron }) => (parseAmount(previous_month_amount_ron) ?? 0n) !== 0n,
    ),
  )
  const transactions = Object.values(data_quality.transactions_by_provider).reduce(
    (sum, count) => sum + count,
    0,
  )
  const missing = data_quality.missing_amount_ron.reduce(
    (sum, group) => sum + group.transaction_count,
    0,
  )
  const hasCurrent = transactions > missing || (parseAmount(summary.living_expenses) ?? 0n) !== 0n

  return categories
    .filter(({ expense_group }) => expense_group === 'living')
    .map((category) => {
      const current = hasCurrent ? parseAmount(category.amount_ron) : null
      const previous = hasPrevious ? parseAmount(category.previous_month_amount_ron) : null
      const change = current !== null && previous !== null ? current - previous : null
      const difference = change !== null && change < 0n ? -change : change

      return {
        id: category.id,
        name: category.name,
        amounts: [
          { label: monthFormat.format(selectedDate.value), cents: current, current: true },
          { label: monthFormat.format(previousDate.value), cents: previous, current: false },
        ],
        difference,
        direction: change === null || change === 0n ? null : change > 0n ? 'increase' : 'decrease',
      }
    })
    .sort((a, b) => {
      const aDifference = a.difference ?? -1n
      const bDifference = b.difference ?? -1n
      if (aDifference === bDifference) return a.name.localeCompare(b.name, 'ro-RO')
      return aDifference > bDifference ? -1 : 1
    })
})

const maximum = computed(() =>
  Math.max(
    0,
    ...rows.value.flatMap(({ amounts }) => amounts.map(({ cents }) => Math.abs(Number(cents ?? 0n)))),
  ),
)
</script>

<template>
  <section v-if="statistics" class="finance-comparison" :aria-labelledby="titleId">
    <h2 :id="titleId">Comparație lunară</h2>
    <p v-if="month === currentMonth" class="finance-comparison__partial">
      Luna selectată este în curs.
    </p>
    <ul v-if="rows.length" class="finance-comparison__list" role="list">
      <li v-for="row in rows" :key="row.id" class="finance-comparison__row">
        <button type="button" class="finance-statistics__link" @click="emit('category', row)">
          <span class="finance-comparison__heading">
            <strong>{{ row.name }}</strong>
            <span
              v-if="row.difference !== null"
              class="finance-comparison__difference"
              :class="row.direction"
            >
              <span v-if="row.direction">{{ row.direction === 'increase' ? '↑' : '↓' }}</span>
              {{ formatRon(row.difference) }}
            </span>
            <span v-else class="finance-comparison__difference">Fără comparație</span>
          </span>
          <span class="finance-comparison__bars">
            <span
              v-for="amount in row.amounts"
              :key="amount.label"
              class="finance-comparison__amount"
            >
              <span>{{ amount.label }}</span>
              <span class="finance-comparison__track" aria-hidden="true">
                <span
                  v-if="amount.cents !== null"
                  class="finance-comparison__bar"
                  :class="{ 'finance-comparison__bar--current': amount.current, 'finance-comparison__bar--negative': amount.cents < 0n }"
                  :style="{ width: `${maximum ? (Math.abs(Number(amount.cents)) / maximum) * 100 : 0}%` }"
                />
              </span>
              <span>{{ amount.cents === null ? 'Fără date' : formatRon(amount.cents) }}</span>
            </span>
          </span>
          <span class="finance-statistics__chevron" aria-hidden="true">›</span>
        </button>
      </li>
    </ul>
    <p v-else class="finance-comparison__empty">Nu există categorii de comparat.</p>
  </section>
</template>

<style scoped>
.finance-comparison {
  margin-top: 12px;
}

.finance-comparison h2 {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
}

.finance-comparison__partial,
.finance-comparison__empty {
  margin: 4px 0;
  color: var(--finance-muted);
  font-size: 11px;
}

.finance-comparison__empty {
  text-align: center;
}

.finance-comparison__list {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-comparison__row {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  padding: 5px 0;
  border-bottom: 1px solid var(--finance-separator);
}

.finance-comparison__row button {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
}

.finance-comparison__heading {
  display: flex;
  grid-column: 1 / -1;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
}

.finance-comparison__heading strong {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 500;
}

.finance-comparison__difference {
  color: var(--finance-muted);
  font-size: 11px;
  text-align: right;
}

.finance-comparison__difference.increase {
  color: #b42318;
}
.finance-comparison__difference.decrease {
  color: var(--finance-credit);
}

@media (prefers-color-scheme: dark) {
  .finance-comparison__difference.increase {
    color: #ff938b;
  }
}

.finance-comparison__bars {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  margin-top: 2px;
  color: var(--finance-muted);
  font-size: 10px;
}

.finance-comparison__amount {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  align-items: center;
  gap: 6px;
}

.finance-comparison__amount > span:last-child {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.finance-comparison__track {
  height: 5px;
  border-radius: 2px;
  background: var(--finance-separator);
}

.finance-comparison__bar {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--finance-muted);
}

.finance-comparison__bar--current {
  background: var(--finance-accent);
}

.finance-comparison__bar--negative {
  border: 1px solid var(--finance-credit);
  background: transparent;
}
</style>
