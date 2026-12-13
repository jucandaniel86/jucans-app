<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue'
import DonutChart from '@/components/charts/DonutChart.vue'
import type { FinanceStatisticsCategory, FinanceSummaryMetric } from '@/services/financeApi'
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

const sections = [
  { id: 'finance-overview-summary', label: 'Situație financiară' },
  { id: 'finance-overview-living', label: 'Cheltuieli de trai' },
] as const
type SectionId = (typeof sections)[number]['id']
const [summarySection, livingSection] = sections
const activeSection = ref<SectionId>(summarySection.id)
const overview = ref<HTMLElement | null>(null)
const sectionNavigation = ref<HTMLElement | null>(null)
const summaryAnchor = ref<HTMLElement | null>(null)
const livingAnchor = ref<HTMLElement | null>(null)
const stickyTop = ref(0)
const sectionGap = 8
let appHeader: HTMLElement | null = null
let layoutObserver: ResizeObserver | undefined

function updateActiveSection() {
  if (!sectionNavigation.value || !livingAnchor.value) return

  const livingTop = livingAnchor.value.getBoundingClientRect().top
  const threshold = stickyTop.value + sectionNavigation.value.offsetHeight + sectionGap
  const page = document.scrollingElement
  const atBottom =
    page && window.scrollY > 0 && window.scrollY + page.clientHeight >= page.scrollHeight - 1
  activeSection.value =
    livingTop <= threshold + 1 || (atBottom && livingTop < window.innerHeight)
      ? livingSection.id
      : summarySection.id
}

function updateLayout() {
  stickyTop.value = appHeader?.getBoundingClientRect().height ?? 0
  updateActiveSection()
}

function goToSection(id: SectionId) {
  const anchor = id === summarySection.id ? summaryAnchor.value : livingAnchor.value
  if (!anchor || !sectionNavigation.value) return

  const top =
    window.scrollY +
    anchor.getBoundingClientRect().top -
    stickyTop.value -
    sectionNavigation.value.offsetHeight -
    sectionGap
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? 'instant' : 'smooth' })
}

watch(livingAnchor, updateLayout, { flush: 'post' })
onMounted(() => {
  // Finance scrolls with the document. The sticky app header includes the safe-area inset.
  appHeader =
    overview.value?.closest('.app-layout__page')?.querySelector<HTMLElement>('.app-header') ?? null
  updateLayout()
  window.addEventListener('scroll', updateActiveSection, { passive: true })
  window.addEventListener('resize', updateLayout)
  if (typeof ResizeObserver !== 'undefined') {
    layoutObserver = new ResizeObserver(updateLayout)
    if (appHeader) layoutObserver.observe(appHeader)
    if (overview.value) layoutObserver.observe(overview.value)
  }
})
onUnmounted(() => {
  window.removeEventListener('scroll', updateActiveSection)
  window.removeEventListener('resize', updateLayout)
  layoutObserver?.disconnect()
})

const incomeRows: { key: FinanceSummaryMetric; name: string }[] = [
  { key: 'salary_income', name: 'Salariu' },
  { key: 'social_benefits_income', name: 'Ajutoare și alocații' },
  { key: 'other_income', name: 'Alte venituri' },
  { key: 'unclassified_income', name: 'Venituri neclasificate' },
]
const otherOutflows: { key: FinanceSummaryMetric; name: string }[] = [
  { key: 'regular_loan_repayments', name: 'Rate lunare' },
  { key: 'family_transfers', name: 'Transferuri familie' },
  { key: 'taxes', name: 'Taxe' },
  { key: 'bank_fees', name: 'Comisioane bancare' },
  { key: 'early_loan_repayments', name: 'Rambursări anticipate' },
  { key: 'unclassified_expenses', name: 'Cheltuieli neclasificate' },
]
const data = computed(() => (entry.value?.status === 'ready' ? entry.value.data : undefined))
const recordedIncomeRows = computed(() =>
  incomeRows.filter(({ key }) => {
    const amount = data.value?.summary[key]
    return amount != null && !isZero(amount)
  }),
)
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

function isZero(value: string) {
  return /^-?0+(?:\.0+)?$/.test(value)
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
  if (isZero(value)) {
    return { direction: 'unchanged', arrow: '', label: `${decimal(value.replace(/^-/, ''))}%` }
  }
  return value.startsWith('-')
    ? { direction: 'decrease', arrow: '↓', label: `${decimal(value)}%` }
    : { direction: 'increase', arrow: '↑', label: `+${decimal(value)}%` }
}

function monthlyChange(current?: string, previous?: string) {
  const money = /^-?\d+\.\d{2}$/
  if (!current || !previous || !money.test(current) || !money.test(previous)) return null

  const previousCents = BigInt(previous.replace('.', ''))
  if (previousCents === 0n) return null

  const delta = BigInt(current.replace('.', '')) - previousCents
  const magnitude = delta < 0n ? -delta : delta
  // Round to hundredths of a percent, matching the category calculations.
  const base = previousCents < 0n ? -previousCents : previousCents
  const rounded = (magnitude * 10_000n + base / 2n) / base
  const digits = rounded.toString().padStart(3, '0')
  return percentageChange(`${delta < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`)
}

const incomeChange = computed(() =>
  monthlyChange(data.value?.summary.income, data.value?.previous_month?.income),
)
const livingExpensesChange = computed(() =>
  monthlyChange(data.value?.summary.living_expenses, data.value?.previous_month?.living_expenses),
)
const surplusTone = computed(() => {
  const amount = data.value?.summary.monthly_surplus
  if (!amount || isZero(amount)) return ''
  return amount.startsWith('-') ? 'negative' : 'positive'
})

const categoryRows = computed(() =>
  categories.value.map((category) => ({
    category,
    change: percentageChange(category.percentage_change),
  })),
)
</script>

<template>
  <div ref="overview" class="finance-overview">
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
        <nav
          ref="sectionNavigation"
          class="finance-overview__section-nav"
          aria-label="Secțiuni prezentare Finance"
          :style="{ top: `${stickyTop}px` }"
        >
          <button
            v-for="section in sections"
            :key="section.id"
            type="button"
            :aria-controls="section.id"
            :aria-current="activeSection === section.id ? 'location' : undefined"
            @click="goToSection(section.id)"
          >
            {{ section.label }}
          </button>
        </nav>
        <div :id="summarySection.id" ref="summaryAnchor">
          <section class="finance-overview__income" aria-label="Venituri înregistrate">
            <button
              class="finance-overview__primary"
              type="button"
              data-metric="income"
              @click="emit('summary', { key: 'income', name: 'Venituri înregistrate' })"
            >
              <span>Venituri înregistrate</span>
              <strong>{{ decimal(data.summary.income) }} RON</strong>
              <span v-if="incomeChange" class="finance-overview__primary-comparison">
                <span
                  class="finance-overview__change"
                  :class="{
                    'finance-overview__positive': incomeChange.direction === 'increase',
                    'finance-overview__negative': incomeChange.direction === 'decrease',
                  }"
                >
                  <span v-if="incomeChange.arrow" aria-hidden="true">{{ incomeChange.arrow }}</span>
                  {{ incomeChange.label }}
                </span>
                <small>vs. luna trecută</small>
              </span>
              <span class="finance-overview__chevron" aria-hidden="true">›</span>
            </button>
            <button
              v-for="row in recordedIncomeRows"
              :key="row.key"
              class="finance-overview__summary-row"
              type="button"
              :data-metric="row.key"
              @click="emit('summary', row)"
            >
              <span>{{ row.name }}</span>
              <strong>{{ decimal(data.summary[row.key]) }} RON</strong>
              <span class="finance-overview__chevron" aria-hidden="true">›</span>
            </button>
          </section>
          <button
            class="finance-overview__primary finance-overview__living"
            type="button"
            data-metric="living_expenses"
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
          <section class="finance-overview__section" aria-label="Alte ieșiri">
            <h2>Alte ieșiri</h2>
            <div class="finance-overview__outflows">
              <button
                v-for="row in otherOutflows"
                :key="row.key"
                class="finance-overview__summary-row"
                type="button"
                :data-metric="row.key"
                @click="emit('summary', row)"
              >
                <span>{{ row.name }}</span>
                <strong>{{ decimal(data.summary[row.key]) }} RON</strong>
                <span class="finance-overview__chevron" aria-hidden="true">›</span>
              </button>
            </div>
          </section>
          <section class="finance-overview__section" aria-label="Flux de numerar">
            <h2>Flux de numerar</h2>
            <div class="finance-overview__cash-flow">
              <button
                v-if="!isZero(data.summary.incoming_family_transfers)"
                class="finance-overview__summary-row"
                type="button"
                data-metric="incoming_family_transfers"
                @click="
                  emit('summary', {
                    key: 'incoming_family_transfers',
                    name: 'Transferuri primite de la familie',
                  })
                "
              >
                <span>Transferuri primite de la familie</span>
                <strong>{{ decimal(data.summary.incoming_family_transfers) }} RON</strong>
                <span class="finance-overview__chevron" aria-hidden="true">›</span>
              </button>
              <button
                v-if="data.summary.unclassified_refunds && !isZero(data.summary.unclassified_refunds)"
                class="finance-overview__summary-row"
                type="button"
                data-metric="unclassified_refunds"
                @click="emit('summary', { key: 'unclassified_refunds', name: 'Retururi neclasificate' })"
              >
                <span>Retururi neclasificate</span>
                <strong>{{ decimal(data.summary.unclassified_refunds) }} RON</strong>
                <span class="finance-overview__chevron" aria-hidden="true">›</span>
              </button>
              <div
                v-if="data.summary.total_inflows !== data.summary.income"
                class="finance-overview__summary-row"
              >
                <span>Total intrări</span>
                <strong>{{ decimal(data.summary.total_inflows) }} RON</strong>
              </div>
              <button
                class="finance-overview__summary-row"
                type="button"
                data-metric="total_expenses"
                @click="emit('summary', { key: 'total_expenses', name: 'Total cheltuieli' })"
              >
                <span>Total cheltuieli</span>
                <strong>{{ decimal(data.summary.total_expenses) }} RON</strong>
                <span class="finance-overview__chevron" aria-hidden="true">›</span>
              </button>
              <button
                class="finance-overview__summary-row finance-overview__cash-total"
                type="button"
                data-metric="total_outflow"
                @click="emit('summary', { key: 'total_outflow', name: 'Total ieșiri' })"
              >
                <span>Total ieșiri</span>
                <strong>{{ decimal(data.summary.total_outflow) }} RON</strong>
                <span class="finance-overview__chevron" aria-hidden="true">›</span>
              </button>
              <div class="finance-overview__summary-row finance-overview__cash-total">
                <span>Surplus lunar</span>
                <strong
                  class="finance-overview__surplus"
                  :class="surplusTone && `finance-overview__${surplusTone}`"
                >
                  {{ surplusTone === 'positive' ? '+' : ''
                  }}{{ decimal(data.summary.monthly_surplus) }} RON
                </strong>
              </div>
              <div class="finance-overview__summary-row finance-overview__saving">
                <span>Capacitate de economisire</span>
                <strong>{{ decimal(data.summary.saving_capacity) }} RON</strong>
                <small>Valoare indicativă înainte de rambursările anticipate</small>
                <small v-if="data.summary.saving_capacity_percentage != null">
                  {{ decimal(data.summary.saving_capacity_percentage) }}% din venitul înregistrat
                </small>
              </div>
            </div>
          </section>
        </div>
        <section
          :id="livingSection.id"
          ref="livingAnchor"
          class="finance-overview__distribution"
          aria-label="Distribuția cheltuielilor de trai"
        >
          <h2>Distribuția cheltuielilor de trai</h2>
          <p v-if="segments.length && categories.some((category) => Number(category.amount_ron) < 0)" class="finance-overview__distribution-empty">
            Diagrama include doar categoriile cu cheltuieli nete pozitive.
          </p>
          <p v-if="!categories.length" class="finance-overview__distribution-empty">
            Nu există cheltuieli de trai pe categorii în această lună.
          </p>
          <div v-else class="finance-overview__breakdown">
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
                    v-if="change || Number(category.previous_month_amount_ron) !== 0"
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

.finance-overview__income,
.finance-overview__cash-flow {
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-overview__primary {
  position: relative;
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 6px;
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
  font-size: clamp(18px, 5.5vw, 22px);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.finance-overview__primary > .finance-overview__primary-comparison {
  display: grid;
  grid-area: 1 / 2 / span 2;
  align-self: center;
  color: var(--finance-muted);
  text-align: right;
}

.finance-overview__living,
.finance-overview__section {
  margin-top: 8px;
}

.finance-overview__section h2 {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
}

.finance-overview__outflows {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.finance-overview__summary-row {
  position: relative;
  display: grid;
  width: 100%;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr) minmax(0, auto);
  align-items: center;
  gap: 2px 8px;
  padding: 5px 22px 5px 8px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 11px;
  text-align: left;
}

button.finance-overview__summary-row {
  min-height: 44px;
  cursor: pointer;
}

.finance-overview__summary-row > span:first-child,
.finance-overview__summary-row small {
  color: var(--finance-muted);
}

.finance-overview__summary-row strong {
  font-size: 13px;
  font-weight: 500;
  text-align: right;
  overflow-wrap: anywhere;
}

.finance-overview__income .finance-overview__summary-row,
.finance-overview__cash-flow .finance-overview__summary-row + .finance-overview__summary-row {
  border-top: 1px solid var(--finance-separator);
}

.finance-overview__outflows .finance-overview__summary-row {
  grid-template-columns: minmax(0, 1fr);
  align-content: center;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-overview__outflows .finance-overview__summary-row strong {
  text-align: left;
}

.finance-overview__cash-total strong {
  font-size: 17px;
  font-weight: 600;
}

.finance-overview__cash-total > span:first-child,
.finance-overview__saving > span:first-child {
  color: var(--finance-text);
  font-weight: 500;
}

.finance-overview__saving small {
  grid-column: 1 / -1;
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

.finance-overview__primary > .finance-overview__chevron,
.finance-overview__summary-row > .finance-overview__chevron {
  right: 8px;
}

.finance-overview__category small,
.finance-overview__quality {
  color: var(--finance-muted);
}

.finance-overview__section-nav {
  position: sticky;
  z-index: 4;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  margin-bottom: 8px;
  border: 1px solid var(--finance-separator);
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
}

.finance-overview__section-nav button {
  min-width: 0;
  min-height: 36px;
  padding: 3px 4px;
  border: 1px solid transparent;
  border-radius: var(--finance-radius);
  background: transparent;
  color: var(--finance-text);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.finance-overview__section-nav button[aria-current='location'] {
  border-color: var(--finance-separator);
  background: var(--finance-background);
  color: var(--finance-accent);
  font-weight: 600;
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
  gap: 4px;
}

.finance-overview__distribution-empty {
  color: var(--finance-muted);
  font-size: 12px;
}

.finance-overview__donut {
  position: relative;
  /* The shared SVG leaves space around the ring, yielding a visible diameter of ~285px. */
  width: min(100%, 340px);
  justify-self: center;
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
  font-size: 11px;
  line-height: 1.1;
  text-align: center;
  pointer-events: none;
}

.finance-overview__donut-total strong {
  color: var(--finance-text);
  font-size: 20px;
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
  grid-template-columns: 16px minmax(0, 1fr) minmax(0, auto) auto;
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

.finance-overview__change--increase,
.finance-overview__negative {
  color: #b42318;
}

.finance-overview__change--decrease,
.finance-overview__positive {
  color: var(--finance-credit);
}

@media (prefers-color-scheme: dark) {
  .finance-overview__change--increase,
  .finance-overview__negative {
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
</style>
