<script setup lang="ts">
import { computed } from 'vue'
import type { FinanceHistory } from '@/services/financeApi'
import FinanceChartTrack from './FinanceChartTrack.vue'
import { financeMonth } from './financeMonth'
import { formatRon, roundDivision, toCents } from './financeMoney'

const props = defineProps<{ months: FinanceHistory['months']; selectedMonth: string }>()
const period = defineModel<number>('period', { required: true })
const periods = [3, 6, 12]
const monthFormat = new Intl.DateTimeFormat('ro-RO', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})

const summaryMetrics = [
  { key: 'income', label: 'Venit mediu înregistrat', average: true },
  { key: 'living_expenses', label: 'Cheltuieli de trai medii', average: true },
  { key: 'saving_capacity', label: 'Capacitate medie de economisire', average: true },
  { key: 'early_loan_repayments', label: 'Total rambursări anticipate', average: false },
] as const

const chartMetrics = [
  {
    id: 'cash-flow',
    title: 'Intrări și ieșiri totale',
    series: [
      { key: 'total_inflows', label: 'Intrări', tone: 'credit' },
      { key: 'total_outflow', label: 'Ieșiri', tone: 'accent' },
    ],
  },
  {
    id: 'living-expenses',
    title: 'Evoluția cheltuielilor de trai',
    series: [{ key: 'living_expenses', label: 'Cheltuieli de trai', tone: 'accent' }],
  },
  {
    id: 'saving-capacity',
    title: 'Evoluția capacității de economisire',
    series: [{ key: 'saving_capacity', label: 'Capacitate de economisire', tone: 'credit' }],
  },
] as const

const timeline = computed(() => {
  const completed = props.months
    .filter((item) => item.month <= props.selectedMonth && !item.is_incomplete)
    .sort((a, b) => a.month.localeCompare(b.month))
  const end = completed.at(-1)?.month
  if (!end) return []

  const byMonth = new Map(completed.map((item) => [item.month, item]))
  return Array.from({ length: period.value }, (_, index) => {
    const date = financeMonth(end)
    date.setUTCMonth(date.getUTCMonth() - period.value + 1 + index)
    const month = date.toISOString().slice(0, 7)
    const item = byMonth.get(month)
    return {
      month,
      label: monthFormat.format(date),
      summary: item?.has_transactions ? item.summary : null,
    }
  })
})

const recorded = computed(() => timeline.value.flatMap(({ summary }) => (summary ? [summary] : [])))
const summary = computed(() =>
  summaryMetrics.map((metric) => {
    const count = recorded.value.length
    if (!count) return { ...metric, cents: null }

    const sum = recorded.value.reduce((total, item) => total + toCents(item[metric.key]), 0n)
    return { ...metric, cents: metric.average ? roundDivision(sum, BigInt(count)) : sum }
  }),
)

const charts = computed(() =>
  chartMetrics.map((chart) => {
    let maximum = 0
    const rows = timeline.value.map(({ month, label, summary }) => ({
      month,
      label,
      values: summary
        ? chart.series.map((series) => {
            const cents = toCents(summary[series.key])
            const magnitude = Math.abs(Number(cents))
            maximum = Math.max(maximum, magnitude)
            return { ...series, cents, magnitude }
          })
        : [],
    }))

    return { ...chart, rows, maximum }
  }),
)
</script>

<template>
  <div class="finance-history-analytics">
    <header class="finance-history-analytics__header">
      <p role="status">Luni folosite la medii: {{ recorded.length }} din {{ timeline.length }}</p>
      <div class="finance-history-analytics__periods" role="group" aria-label="Perioada analizată">
        <button
          v-for="option in periods"
          :key="option"
          type="button"
          :aria-label="`${option} luni`"
          :aria-pressed="period === option"
          @click="period = option"
        >
          {{ option }}L
        </button>
      </div>
    </header>

    <dl class="finance-history-analytics__summary">
      <div v-for="metric in summary" :key="metric.key" :data-metric="metric.key">
        <dt>{{ metric.label }}</dt>
        <dd
          :data-tone="
            metric.key === 'saving_capacity' && metric.cents !== null
              ? metric.cents < 0n
                ? 'negative'
                : metric.cents > 0n
                  ? 'credit'
                  : undefined
              : undefined
          "
        >
          {{ metric.cents === null ? '—' : formatRon(metric.cents) }}
        </dd>
      </div>
    </dl>

    <p v-if="!timeline.length" class="finance-history-analytics__empty">
      Nu există luni încheiate în perioada selectată.
    </p>
    <section v-for="chart in timeline.length ? charts : []" :key="chart.id" :data-chart="chart.id">
      <h2>{{ chart.title }}</h2>
      <div v-if="chart.series.length > 1" class="finance-history-analytics__legend">
        <span v-for="series in chart.series" :key="series.key">
          <span :data-tone="series.tone" aria-hidden="true"></span> {{ series.label }}
        </span>
      </div>
      <ul class="finance-history-analytics__chart" role="list">
        <li v-for="row in chart.rows" :key="row.month">
          <time :datetime="row.month">{{ row.label }}</time>
          <div class="finance-history-analytics__bars">
            <span v-if="!row.values.length" class="finance-history-analytics__gap">Fără date</span>
            <div
              v-for="value in row.values"
              :key="value.key"
              class="finance-history-analytics__value"
            >
              <FinanceChartTrack
                :fill="chart.maximum ? (value.magnitude / chart.maximum) * 100 : 0"
                :tone="value.cents < 0n ? 'negative' : value.tone"
              />
              <span :aria-label="`${value.label}: ${formatRon(value.cents)}`">{{
                formatRon(value.cents)
              }}</span>
            </div>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.finance-history-analytics {
  display: grid;
  gap: 10px;
  font-size: 11px;
}

.finance-history-analytics__header,
.finance-history-analytics__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.finance-history-analytics__header {
  justify-content: space-between;
}

.finance-history-analytics__header p,
.finance-history-analytics__empty {
  margin: 0;
  color: var(--finance-muted);
}

.finance-history-analytics__periods {
  display: flex;
  padding: 2px;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-history-analytics__periods button {
  min-width: 34px;
  min-height: 36px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--finance-radius);
  background: transparent;
  color: var(--finance-text);
  font: inherit;
  cursor: pointer;
}

.finance-history-analytics__periods button[aria-pressed='true'] {
  background: var(--finance-background);
  color: var(--finance-accent);
  font-weight: 600;
}

.finance-history-analytics__summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  margin: 0;
}

.finance-history-analytics__summary > div {
  padding: 6px 8px;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-history-analytics__summary dt {
  color: var(--finance-muted);
}

.finance-history-analytics__summary dd {
  margin: 2px 0 0;
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.finance-history-analytics__summary [data-tone='credit'] {
  color: var(--finance-credit);
}

.finance-history-analytics__summary [data-tone='negative'] {
  color: var(--finance-negative);
}

.finance-history-analytics h2 {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
}

.finance-history-analytics__legend {
  color: var(--finance-muted);
}

.finance-history-analytics__legend [data-tone] {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background: var(--finance-accent);
}

.finance-history-analytics__legend [data-tone='credit'] {
  background: var(--finance-credit);
}

.finance-history-analytics__chart {
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-history-analytics__chart li {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 3px 0;
  border-bottom: 1px solid var(--finance-separator);
}

[data-chart='cash-flow'] .finance-history-analytics__chart li {
  min-height: 34px;
}

.finance-history-analytics__chart time,
.finance-history-analytics__gap {
  color: var(--finance-muted);
}

.finance-history-analytics__bars {
  display: grid;
  gap: 2px;
}

.finance-history-analytics__value {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(72px, 30%, 104px);
  align-items: center;
  gap: 6px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
</style>
