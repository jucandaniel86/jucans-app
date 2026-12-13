<script setup lang="ts">
import { computed, ref, useId, watch, watchEffect } from 'vue'
import type { FinanceStatisticsCategory, FinanceStatisticsMerchant } from '@/services/financeApi'
import { useFinanceStatisticsStore } from '@/stores/financeStatistics'
import FinanceMerchantAnalysis from './FinanceMerchantAnalysis.vue'
import FinanceMonthlyComparison from './FinanceMonthlyComparison.vue'
import { formatRon, roundDivision, toCents } from './financeMoney'

type Category = Pick<FinanceStatisticsCategory, 'id' | 'name'>

const props = defineProps<{ month: string; active: boolean }>()
const emit = defineEmits<{
  monthTransactions: [month: string, category?: Category]
  categoryTransactions: [category: Category]
  merchantTransactions: [merchant: Pick<FinanceStatisticsMerchant, 'id' | 'name'>]
}>()
const titleId = useId()
const periods = [3, 6, 12] as const
const period = ref<(typeof periods)[number]>(12)
const categoryId = ref<number | null>(null)
const statistics = useFinanceStatisticsStore()
const entry = computed(() => statistics.entries.get(props.month))
watchEffect(() => {
  if (props.active && !entry.value) void statistics.load(props.month)
})

const categoryOptions = computed(() => {
  if (entry.value?.status !== 'ready') return []

  const { categories, monthly_trend } = entry.value.data
  const living = new Map<number, string>()
  for (const { id, name, expense_group } of [
    ...(monthly_trend ?? []).flatMap(({ categories }) => categories ?? []),
    ...categories,
  ]) {
    if (expense_group === 'living') living.set(id, name)
  }
  return [...living].sort((a, b) => a[1].localeCompare(b[1], 'ro-RO'))
})

watch(categoryOptions, (options) => {
  if (
    entry.value?.status === 'ready' &&
    categoryId.value !== null &&
    !options.some(([id]) => id === categoryId.value)
  ) {
    categoryId.value = null
  }
})

const monthFormat = new Intl.DateTimeFormat('ro-RO', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})

const rows = computed(() => {
  if (entry.value?.status !== 'ready') return []

  const start = new Date(`${props.month}-01T00:00:00Z`)
  start.setUTCMonth(start.getUTCMonth() - period.value + 1)
  const firstMonth = start.toISOString().slice(0, 7)

  return (entry.value.data.monthly_trend ?? [])
    .filter(
      ({ month }) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= firstMonth && month <= props.month,
    )
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(({ month, summary, categories }) => {
      let amount = summary?.living_expenses
      if (categoryId.value !== null) {
        const category = categories?.find(
          ({ id, expense_group }) => id === categoryId.value && expense_group === 'living',
        )
        amount = category ? category.amount_ron : '0.00'
      }
      // The API also returns zero-filled summaries for months with no usable records.
      const hasActivity =
        categories?.some(({ transaction_count }) => transaction_count > 0) ||
        Object.values(summary ?? {}).some(
          (value) => Number.isFinite(Number(value)) && Number(value) !== 0,
        )
      const cents =
        amount != null && /^-?\d+(?:\.\d{1,2})?$/.test(amount) && hasActivity ? toCents(amount) : null

      return {
        month,
        label: monthFormat.format(new Date(`${month}-01T00:00:00Z`)),
        cents,
        value: cents === null ? null : Number(cents),
        amountLabel: cents === null ? 'Fără date' : formatRon(cents),
      }
    })
})
const maximum = computed(() => Math.max(0, ...rows.value.map(({ value }) => Math.abs(value ?? 0))))
const average = computed(() => {
  const today = new Date()
  const currentMonth = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1))
    .toISOString()
    .slice(0, 7)
  const completed = rows.value.flatMap(({ month, cents }) =>
    month < currentMonth && cents !== null ? [cents] : [],
  )
  if (!completed.length) return 'Fără date'

  const count = BigInt(completed.length)
  const total = completed.reduce((sum, cents) => sum + cents, 0n)
  return formatRon(roundDivision(total, count))
})

function openMonth(month: string) {
  const category = categoryOptions.value.find(([id]) => id === categoryId.value)
  emit('monthTransactions', month, category ? { id: category[0], name: category[1] } : undefined)
}
</script>

<template>
  <section class="finance-statistics" :aria-labelledby="titleId">
    <header class="finance-statistics__header">
      <h2 :id="titleId">Cheltuieli de trai lunare</h2>
      <div class="finance-statistics__periods" role="group" aria-label="Perioadă">
        <button
          v-for="months in periods"
          :key="months"
          type="button"
          :aria-pressed="period === months"
          @click="period = months"
        >
          {{ months }}L
        </button>
      </div>
    </header>
    <div v-if="entry?.status === 'ready'" class="finance-statistics__details">
      <p class="finance-statistics__average" aria-live="polite">
        Medie lunară · <strong>{{ average }}</strong>
      </p>
      <select v-model="categoryId" class="finance-statistics__category" aria-label="Categorie">
        <option :value="null">Toate categoriile</option>
        <option v-for="[id, name] in categoryOptions" :key="id" :value="id">{{ name }}</option>
      </select>
    </div>
    <p v-if="!entry || entry.status === 'loading'" class="finance__status" role="status">
      Se încarcă…
    </p>
    <div v-else-if="entry.status === 'error'" class="finance__status finance__status--error">
      <p role="alert">Nu am putut încărca statisticile Finance.</p>
      <button class="finance__action" type="button" @click="statistics.retry(month)">
        Încearcă din nou
      </button>
    </div>
    <ul
      v-else-if="rows.length"
      class="finance-statistics__chart"
      role="list"
      :aria-labelledby="titleId"
    >
      <li
        v-for="row in rows"
        :key="row.month"
        :aria-current="row.month === month ? 'date' : undefined"
      >
        <button type="button" class="finance-statistics__link" @click="openMonth(row.month)">
          <time :datetime="row.month">{{ row.label }}</time>
          <span class="finance-statistics__track" aria-hidden="true">
            <span
              v-if="row.value !== null"
              class="finance-statistics__bar"
              :class="{ 'finance-statistics__bar--negative': row.value < 0 }"
              :style="{ width: `${maximum ? (Math.abs(row.value) / maximum) * 100 : 0}%` }"
            />
          </span>
          <span
            class="finance-statistics__amount"
            :class="{ 'finance-statistics__amount--missing': row.value === null }"
          >
            {{ row.amountLabel }}
          </span>
          <span class="finance-statistics__chevron" aria-hidden="true">›</span>
        </button>
      </li>
    </ul>
    <p v-else class="finance__status">Nu există date lunare disponibile.</p>
  </section>
  <FinanceMerchantAnalysis
    :statistics="entry?.status === 'ready' ? entry.data : undefined"
    @merchant="emit('merchantTransactions', $event)"
  />
  <FinanceMonthlyComparison
    :month="month"
    :statistics="entry?.status === 'ready' ? entry.data : undefined"
    @category="emit('categoryTransactions', $event)"
  />
</template>

<style scoped>
.finance-statistics__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.finance-statistics h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.finance-statistics__periods {
  display: flex;
  padding: 2px;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-statistics__periods button {
  min-width: 34px;
  min-height: 32px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--finance-radius);
  background: transparent;
  color: var(--finance-text);
  font-size: 11px;
  cursor: pointer;
}

.finance-statistics__periods button[aria-pressed='true'] {
  background: var(--finance-background);
  color: var(--finance-accent);
  font-weight: 600;
}

.finance-statistics__details {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 2px 0 4px;
}

.finance-statistics__average {
  margin: 0;
  color: var(--finance-muted);
  font-size: 11px;
}

.finance-statistics__average strong {
  color: var(--finance-text);
  font-weight: 500;
}

.finance-statistics__category {
  min-width: 0;
  max-width: 50%;
  min-height: 32px;
  padding: 0 4px;
  border: 1px solid var(--finance-separator);
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  color: var(--finance-text);
  font-size: 12px;
}

.finance__status {
  margin: 12px 0;
  color: var(--finance-muted);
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

.finance-statistics__chart {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 11px;
}

.finance-statistics__chart li {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  padding: 4px;
  border-bottom: 1px solid var(--finance-separator);
}

.finance-statistics__chart button {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  gap: 8px;
  min-height: 24px;
}

.finance-statistics__chart li[aria-current='date'] {
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  font-weight: 600;
}

.finance-statistics__track {
  height: 8px;
  border-radius: 2px;
  background: var(--finance-separator);
}

.finance-statistics__bar {
  display: block;
  min-width: 2px;
  height: 100%;
  border-radius: inherit;
  background: var(--finance-muted);
}

[aria-current='date'] .finance-statistics__bar {
  background: var(--finance-accent);
}

.finance-statistics__chart .finance-statistics__bar--negative {
  background: transparent;
  border: 1px solid var(--finance-credit);
}

.finance-statistics__amount {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.finance-statistics__amount--missing {
  color: var(--finance-muted);
}
</style>
