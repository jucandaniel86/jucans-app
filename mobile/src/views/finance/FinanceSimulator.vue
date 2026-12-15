<script setup lang="ts">
import { computed, useId } from 'vue'
import AppInput from '@/components/ui/AppInput.vue'
import FinanceMonthNavigator from './FinanceMonthNavigator.vue'
import { financeMonth } from './financeMonth'
import { formatCurrency, formatRon, roundDivision, toCents } from './financeMoney'
import {
  budgetInput,
  historicalBudget,
  parseBudgetInput,
  type SimulatorBudget,
} from './financeSimulatorBudget'
import type { HistoryEntry } from './useFinanceHistory'

const props = defineProps<{ history: HistoryEntry; selectedMonth: string }>()
const emit = defineEmits<{ retryHistory: [] }>()
const name = defineModel<string>('name', { required: true })
const amount = defineModel<string>('amount', { required: true })
const currency = defineModel<'RON' | 'EUR'>('currency', { required: true })
const duration = defineModel<string>('duration', { required: true })
const startMonth = defineModel<string>('startMonth', { required: true })
const budget = defineModel<SimulatorBudget>('budget', { required: true })
const currencies = ['RON', 'EUR'] as const
const periods = [3, 6, 12] as const
const titleId = useId()
const monthId = useId()
const monthlyId = useId()
const budgetId = useId()
const capacityId = useId()
const equivalentId = useId()
const monthInput = document.createElement('input')
monthInput.type = 'month'
const supportsMonthInput = monthInput.type === 'month'

const amountInCents = computed(() => {
  const value = amount.value.trim()
  return /^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(value) ? toCents(value.replace(',', '.')) : 0n
})
const monthCount = computed(() => {
  const value = duration.value.trim()
  return /^\d+$/.test(value) ? BigInt(value) : 0n
})
const monthlyAmount = computed(() =>
  amountInCents.value > 0n && monthCount.value > 0n
    ? formatCurrency(roundDivision(amountInCents.value, monthCount.value), currency.value)
    : '—',
)
const averages = computed(() =>
  props.history.status === 'ready'
    ? historicalBudget(props.history.data.months, props.selectedMonth, budget.value.period)
    : null,
)
const inflows = computed(() => budget.value.inflows ?? budgetInput(averages.value?.inflows))
const outflows = computed(() => budget.value.outflows ?? budgetInput(averages.value?.outflows))
const inflowCents = computed(() => parseBudgetInput(inflows.value))
const outflowCents = computed(() => parseBudgetInput(outflows.value))
const capacity = computed(() =>
  inflowCents.value === null || outflowCents.value === null
    ? null
    : inflowCents.value - outflowCents.value,
)

const exchangeRate = computed(() => {
  const value = budget.value.exchangeRate.trim().replace(',', '.')
  if (!/^(?:\d+(?:\.\d{1,10})?|\.\d{1,10})$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  const units = BigInt(`${whole}${fraction}`)
  return units > 0n ? { units, scale: 10n ** BigInt(fraction.length) } : null
})
const equivalent = computed(() => {
  if (!exchangeRate.value || amountInCents.value <= 0n || monthCount.value <= 0n) return null
  const { units, scale } = exchangeRate.value
  return roundDivision(amountInCents.value * units, monthCount.value * scale)
})

function changeStartMonth(offset: number) {
  const month = financeMonth(startMonth.value)
  month.setUTCMonth(month.getUTCMonth() + offset)
  startMonth.value = month.toISOString().slice(0, 7)
}
</script>

<template>
  <section class="finance-objective" :aria-labelledby="titleId">
    <h3 :id="titleId">Obiectiv financiar</h3>
    <AppInput v-model="name" label="Denumire obiectiv" />
    <div class="finance-objective__grid">
      <AppInput
        v-model="amount"
        label="Sumă"
        inputmode="decimal"
        :error="amount.trim() && amountInCents <= 0n ? 'Sumă pozitivă, cu maximum 2 zecimale.' : ''"
      />
      <fieldset class="finance-objective__currency">
        <legend>Monedă</legend>
        <div class="finance-section-tabs">
          <button
            v-for="option in currencies"
            :key="option"
            type="button"
            :aria-pressed="currency === option"
            @click="currency = option"
          >
            {{ option }}
          </button>
        </div>
      </fieldset>
      <AppInput
        v-model="duration"
        label="Perioadă (luni)"
        inputmode="numeric"
        :error="duration.trim() && monthCount <= 0n ? 'Introdu un număr întreg pozitiv.' : ''"
      />
      <div v-if="supportsMonthInput" class="finance-objective__month">
        <label :for="monthId">Începând cu</label>
        <input :id="monthId" v-model="startMonth" type="month" />
      </div>
      <div v-else class="finance-objective__month" role="group" :aria-labelledby="monthId">
        <span :id="monthId">Începând cu</span>
        <FinanceMonthNavigator :month="financeMonth(startMonth)" @change="changeStartMonth" />
      </div>
    </div>
    <div class="finance-objective__total">
      <label :for="monthlyId">Necesar lunar</label>
      <output :id="monthlyId">{{ monthlyAmount }}</output>
    </div>
  </section>
  <section class="finance-objective finance-budget" :aria-labelledby="budgetId">
    <header class="finance-budget__header">
      <h3 :id="budgetId">Buget lunar estimat</h3>
      <div
        class="finance-section-tabs finance-budget__periods"
        role="group"
        aria-label="Referință istorică"
      >
        <button
          v-for="period in periods"
          :key="period"
          type="button"
          :aria-label="`${period} luni`"
          :aria-pressed="budget.period === period"
          @click="budget = { ...budget, period }"
        >
          {{ period }}L
        </button>
      </div>
    </header>
    <p v-if="history.status === 'loading'" role="status">Se încarcă istoricul…</p>
    <div v-else-if="history.status === 'error'" class="finance-budget__header">
      <p role="alert">Istoricul nu a putut fi încărcat.</p>
      <button class="finance-budget__action" type="button" @click="emit('retryHistory')">
        Încearcă din nou
      </button>
    </div>
    <div v-else class="finance-budget__header">
      <p role="status">
        Luni folosite la medii: {{ averages?.count ?? 0 }} din {{ budget.period }}
        <span v-if="!averages"> · Fără date istorice</span>
      </p>
      <button
        v-if="averages && (budget.inflows !== null || budget.outflows !== null)"
        class="finance-budget__action"
        type="button"
        @click="budget = { ...budget, inflows: null, outflows: null }"
      >
        Restabilește mediile
      </button>
    </div>
    <div class="finance-objective__grid">
      <AppInput
        :model-value="inflows"
        label="Venituri estimate (RON)"
        inputmode="decimal"
        :error="inflows.trim() && inflowCents === null ? 'Introdu o sumă validă.' : ''"
        @update:model-value="budget = { ...budget, inflows: $event }"
      />
      <AppInput
        :model-value="outflows"
        label="Ieșiri estimate (RON)"
        inputmode="decimal"
        :error="outflows.trim() && outflowCents === null ? 'Introdu o sumă validă.' : ''"
        @update:model-value="budget = { ...budget, outflows: $event }"
      />
    </div>
    <div class="finance-objective__total">
      <label :for="capacityId">Capacitate de economisire estimată</label>
      <output
        :id="capacityId"
        :data-tone="
          capacity === null
            ? undefined
            : capacity > 0n
              ? 'credit'
              : capacity < 0n
                ? 'negative'
                : undefined
        "
      >
        {{ capacity === null ? '—' : formatRon(capacity) }}
      </output>
    </div>
    <template v-if="currency === 'EUR'">
      <AppInput
        :model-value="budget.exchangeRate"
        label="Curs RON/EUR"
        placeholder="Introdu cursul manual"
        inputmode="decimal"
        :error="budget.exchangeRate.trim() && !exchangeRate ? 'Introdu un curs pozitiv valid.' : ''"
        @update:model-value="budget = { ...budget, exchangeRate: $event }"
      />
      <div class="finance-objective__total">
        <label :for="equivalentId">Necesar lunar în RON</label>
        <output :id="equivalentId">{{ equivalent === null ? '—' : formatRon(equivalent) }}</output>
      </div>
    </template>
  </section>
</template>

<style scoped>
@import './financeSectionTabs.css';

.finance-objective {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--finance-separator);
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-objective h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.finance-objective__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2) var(--space-3);
  align-items: start;
}

.finance-objective :deep(.app-input),
.finance-objective__month {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}

.finance-objective :deep(.app-input__label),
.finance-objective__month > :is(label, span),
.finance-objective__currency legend {
  padding: 0;
  color: var(--finance-text);
  font-size: 12px;
  font-weight: 500;
}

.finance-objective :deep(.app-input__control),
.finance-objective__month input,
.finance-objective__month :deep(.finance__month) {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 0 var(--space-2);
  border: 1px solid var(--finance-separator);
  border-radius: var(--finance-radius);
  background: var(--finance-background);
  color: var(--finance-text);
  font-size: 16px;
}

.finance-objective :deep(.app-input__control[aria-invalid='true']) {
  border-color: var(--color-error);
}

.finance-objective__month :deep(.finance__month) {
  padding: 0;
  font-size: 12px;
}

.finance-objective__month :deep(.finance__month button) {
  width: 30px;
  flex-basis: 30px;
  color: inherit;
}

.finance-objective__currency {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.finance-objective .finance-section-tabs {
  position: static;
  padding: 0;
  margin: var(--space-1) 0 0;
}

.finance-objective .finance-section-tabs button {
  min-height: 42px;
  font-size: 12px;
}

.finance-objective__total {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-1) var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--finance-separator);
  font-size: 13px;
  font-weight: 500;
}

.finance-objective__total output {
  color: var(--finance-accent);
  font-size: 20px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.finance-budget {
  margin-top: var(--space-2);
}

.finance-budget__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-1) var(--space-2);
}

.finance-budget p {
  margin: 0;
  font-size: 12px;
}

.finance-budget .finance-budget__periods {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 0;
}

.finance-budget__periods button {
  min-width: 34px;
}

.finance-budget__action {
  min-height: 36px;
  padding: 0 var(--space-1);
  border: 0;
  background: transparent;
  color: var(--finance-accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.finance-budget output[data-tone='credit'] {
  color: var(--finance-credit);
}

.finance-budget output[data-tone='negative'] {
  color: var(--finance-negative);
}
</style>
