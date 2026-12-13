<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type {
  FinanceCategory,
  FinanceStatistics,
  FinanceStatisticsMerchant,
} from '@/services/financeApi'
import { categoryIcons } from './categoryIcons'
import { formatRon, roundDivision, toCents } from './financeMoney'

const props = defineProps<{ statistics: FinanceStatistics | undefined }>()
const emit = defineEmits<{ merchant: [merchant: Pick<FinanceStatisticsMerchant, 'id' | 'name'>] }>()
const titleId = useId()
const categoryId = ref<number | null>(null)
const failedLogos = ref(new Set<string>())
const integerFormat = new Intl.NumberFormat('ro-RO')
const shareFormat = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 1 })

const categories = computed(() => {
  if (!props.statistics) return []

  const { merchants, categories, monthly_trend } = props.statistics
  const available = new Map<number, Pick<FinanceCategory, 'id' | 'name' | 'icon'>>()
  for (const { id, name, icon } of [
    ...(monthly_trend ?? []).flatMap((month) => month.categories ?? []),
    ...categories,
  ]) {
    available.set(id, { id, name, icon })
  }
  for (const { category_id } of merchants ?? []) {
    if (!available.has(category_id)) {
      available.set(category_id, {
        id: category_id,
        name: `Categorie #${category_id}`,
        icon: 'tag',
      })
    }
  }
  return [...available.values()].sort((a, b) => a.name.localeCompare(b.name, 'ro-RO'))
})

watch(categories, (available) => {
  if (
    props.statistics &&
    categoryId.value !== null &&
    !available.some(({ id }) => id === categoryId.value)
  ) {
    categoryId.value = null
  }
})

const supermarket = computed(() =>
  categories.value.find(({ name }) => name.toLowerCase() === 'supermarket'),
)
const selectedCategory = computed(() =>
  categoryId.value === null
    ? supermarket.value
    : categories.value.find(({ id }) => id === categoryId.value),
)
const merchants = computed(() =>
  (props.statistics?.merchants ?? [])
    .filter(
      ({ category_id, transaction_count }) =>
        category_id === selectedCategory.value?.id && transaction_count > 0,
    )
    .map((merchant) => ({ ...merchant, cents: toCents(merchant.amount_ron) }))
    .sort((a, b) =>
      a.cents === b.cents ? a.name.localeCompare(b.name, 'ro-RO') : a.cents > b.cents ? -1 : 1,
    ),
)
const total = computed(() => merchants.value.reduce((sum, merchant) => sum + merchant.cents, 0n))
const count = computed(() =>
  merchants.value.reduce((sum, merchant) => sum + merchant.transaction_count, 0),
)

function averageAmount(cents: bigint, transactions: number) {
  if (!transactions) return '—'
  return formatRon(roundDivision(cents, BigInt(transactions)))
}

const rows = computed(() =>
  merchants.value.map((merchant) => ({
    ...merchant,
    totalLabel: formatRon(merchant.cents),
    averageLabel:
      merchant.average_amount_ron === null
        ? averageAmount(merchant.cents, merchant.transaction_count)
        : formatRon(toCents(merchant.average_amount_ron)),
    share:
      total.value === 0n
        ? 0
        : Number(roundDivision(merchant.cents * 1000n, total.value)) / 10,
  })),
)
</script>

<template>
  <section v-if="statistics" class="finance-merchants" :aria-labelledby="titleId">
    <header class="finance-merchants__header">
      <h2 :id="titleId">Analiză comercianți</h2>
      <select v-model="categoryId" aria-label="Categorie comercianți">
        <option :value="null">Supermarket</option>
        <template v-for="category in categories" :key="category.id">
          <option v-if="category.id !== supermarket?.id" :value="category.id">
            {{ category.name }}
          </option>
        </template>
      </select>
    </header>

    <dl class="finance-merchants__summary">
      <div>
        <dt>Cheltuieli totale</dt>
        <dd>{{ formatRon(total) }}</dd>
      </div>
      <div>
        <dt>Tranzacții</dt>
        <dd>{{ integerFormat.format(count) }}</dd>
      </div>
      <div>
        <dt>Medie pe tranzacție</dt>
        <dd>{{ averageAmount(total, count) }}</dd>
      </div>
      <div>
        <dt>Comercianți activi</dt>
        <dd>{{ integerFormat.format(merchants.length) }}</dd>
      </div>
    </dl>

    <ul v-if="rows.length" class="finance-merchants__list" role="list">
      <li v-for="merchant in rows" :key="merchant.id" class="finance-merchants__row">
        <button type="button" class="finance-statistics__link" @click="emit('merchant', merchant)">
          <span class="finance-merchants__logo">
            <img
              v-if="merchant.logo && !failedLogos.has(merchant.logo)"
              :src="merchant.logo"
              alt=""
              loading="lazy"
              @error="merchant.logo && failedLogos.add(merchant.logo)"
            />
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path :d="categoryIcons[selectedCategory?.icon ?? 'tag'] ?? categoryIcons.tag" />
            </svg>
          </span>
          <strong class="finance-merchants__name">{{ merchant.name }}</strong>
          <strong class="finance-merchants__number">{{ merchant.totalLabel }}</strong>
          <small>
            {{ integerFormat.format(merchant.transaction_count) }}
            {{ merchant.transaction_count === 1 ? 'tranzacție' : 'tranzacții' }}
          </small>
          <small class="finance-merchants__number">Medie {{ merchant.averageLabel }}</small>
          <span class="finance-merchants__track" aria-hidden="true">
            <span :style="{ width: `${Math.max(0, Math.min(100, merchant.share))}%` }" />
          </span>
          <small class="finance-merchants__number">{{ shareFormat.format(merchant.share) }}%</small>
          <span class="finance-statistics__chevron" aria-hidden="true">›</span>
        </button>
      </li>
    </ul>
    <p v-else class="finance-merchants__empty">Niciun comerciant activ în această lună.</p>
  </section>
</template>

<style scoped>
.finance-merchants {
  margin-top: 12px;
}

.finance-merchants__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.finance-merchants h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.finance-merchants select {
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

.finance-merchants__summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 12px;
  margin: 2px 0 4px;
  font-size: 11px;
}

.finance-merchants__summary > div {
  padding: 4px 0;
  border-bottom: 1px solid var(--finance-separator);
}

.finance-merchants__summary dt,
.finance-merchants__row small,
.finance-merchants__empty {
  color: var(--finance-muted);
}

.finance-merchants__summary dd {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.finance-merchants__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-merchants__row {
  padding: 6px 0;
  border-bottom: 1px solid var(--finance-separator);
  font-size: 12px;
}

.finance-merchants__row button {
  display: grid;
  width: 100%;
  grid-template-columns: 28px minmax(0, 1fr) minmax(0, auto);
  align-items: center;
  gap: 2px 6px;
}

.finance-merchants__logo {
  display: grid;
  grid-row: span 3;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  color: var(--finance-accent);
}

.finance-merchants__logo img {
  width: 24px;
  height: 24px;
  object-fit: contain;
}

.finance-merchants__logo svg {
  width: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.finance-merchants__row strong {
  font-weight: 500;
}

.finance-merchants__row small {
  font-size: 10px;
}

.finance-merchants__name,
.finance-merchants__number {
  overflow-wrap: anywhere;
}

.finance-merchants__number {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.finance-merchants__track {
  height: 3px;
  border-radius: 2px;
  background: var(--finance-separator);
}

.finance-merchants__track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--finance-accent);
}

.finance-merchants__empty {
  margin: 8px 0;
  font-size: 11px;
  text-align: center;
}
</style>
