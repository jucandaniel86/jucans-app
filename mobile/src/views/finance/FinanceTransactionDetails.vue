<script setup lang="ts">
import { computed, ref } from 'vue'
import type { FinanceTransaction } from '@/services/financeApi'
import FinanceShoppingListAssociation from './FinanceShoppingListAssociation.vue'

const props = defineProps<{
  transaction: FinanceTransaction
  typeLabel: string
  sign: string
  iconPath: string
  saveShoppingList?: (listId: number | null) => Promise<FinanceTransaction | undefined>
}>()

const updatedTransaction = ref<FinanceTransaction>()
const transaction = computed(() => updatedTransaction.value ?? props.transaction)
const failedLogo = ref<string>()
const copyStatus = ref('')
const integerFormat = new Intl.NumberFormat('ro-RO')
const dateTimeFormat = new Intl.DateTimeFormat('ro-RO', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
})
const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: 'UTC' })

function readableDate(value: string, withTime = false) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return withTime ? dateTimeFormat.format(date) + ' UTC' : dateFormat.format(date)
}

function money(value: string, currency: string, showExact = false) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value)
  if (!match) return value + ' ' + currency

  const [, sign, whole = '0', fraction = ''] = match
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2))
  const rounded = cents + (Number(fraction[2] ?? 0) >= 5 ? 1n : 0n)
  const decimals = (rounded % 100n).toString().padStart(2, '0')
  const formatted =
    (sign ? '−' : '') + integerFormat.format(rounded / 100n) + ',' + decimals + ' ' + currency
  return showExact && /[1-9]/.test(fraction.slice(2))
    ? formatted + ' (extras: ' + value + ' ' + currency + ')'
    : formatted
}

const title = computed(
  () => transaction.value.merchant?.name || transaction.value.to || props.typeLabel,
)
const summaryAmount = computed(() => {
  const { amount_ron, amount, currency } = transaction.value
  const value = amount_ron ?? amount
  return (
    props.sign +
    money(props.sign ? value.replace(/^-/, '') : value, amount_ron === null ? currency : 'RON')
  )
})

type Field = [label: string, value: string | null | undefined]

const essential = computed(() => {
  const row = transaction.value
  const recipient = row.to ?? row.details?.recipient
  const fields: Field[] = [
    ['Tip', props.typeLabel],
    ['Destinatar', recipient === title.value ? null : recipient],
    [
      'Sumă originală',
      row.currency !== 'RON' && row.amount_ron !== null ? money(row.amount, row.currency) : null,
    ],
    ['Note', row.details?.notes],
  ]
  return fields.filter(([, value]) => value)
})

const metadataLabels: Record<string, string> = {
  original_type: 'Tip original',
  description: 'Descriere originală',
  merchant: 'Comerciant din extras',
  recipient: 'Destinatar din extras',
  sender: 'Ordonator',
  location: 'Locație',
  terminal: 'Terminal',
  reference: 'Referință',
  authorization_number: 'Număr autorizare',
  authorization_date: 'Data autorizării',
  source_account: 'Cont sursă',
  destination_account: 'Cont destinație',
  timestamp_utc: 'Dată din extras (UTC)',
  original_amount: 'Sumă din extras',
  settlement_amount: 'Sumă decontată',
  input_amount: 'Sumă de intrare',
  output_amount: 'Sumă de ieșire',
  fee_amount: 'Sumă comision',
  usd_equivalent: 'Echivalent în USD',
  reported_exchange_rate: 'Curs din extras',
}
const amountCurrencies: Record<string, string> = {
  original_amount: 'original_currency',
  settlement_amount: 'settlement_currency',
  input_amount: 'input_currency',
  output_amount: 'output_currency',
  fee_amount: 'fee_currency',
}

function providerFields(details: Record<string, unknown>, skip = new Set<string>()): Field[] {
  return Object.entries(details).flatMap(([key, value]) => {
    if (skip.has(key) || value == null || value === '') return []
    const label = metadataLabels[key] ?? key.replaceAll('_', ' ')
    const currency = details[amountCurrencies[key] ?? '']
    if (typeof value === 'string') {
      if (key === 'authorization_date' || key === 'timestamp_utc') {
        return [[label, readableDate(value, key === 'timestamp_utc')]]
      }
      if (typeof currency === 'string' || key === 'usd_equivalent') {
        return [[label, money(value, typeof currency === 'string' ? currency : 'USD', true)]]
      }
    }
    return [[label, typeof value === 'object' ? JSON.stringify(value) : String(value)]]
  })
}

const technical = computed(() => {
  const row = transaction.value
  const details = row.details ?? {}
  const exchange = details.exchange
  const hasConversion =
    row.currency !== 'RON' ||
    (row.exchange_rate !== null && !/^1(?:\.0+)?$/.test(row.exchange_rate)) ||
    Object.entries(details).some(
      ([key, value]) => key.endsWith('_currency') && typeof value === 'string' && value !== 'RON',
    )
  const skip = new Set(['exchange', 'linked_transactions', 'notes'])
  if (!hasConversion) skip.add('reported_exchange_rate')
  const fields: Field[] = [
    ['Furnizor', row.provider === 'ing' ? 'ING' : 'Nexo'],
    [
      'Sumă exactă din extras',
      /\.\d{2}\d*[1-9]/.test(row.amount) ? row.amount + ' ' + row.currency : null,
    ],
    ['Curs de schimb', hasConversion ? row.exchange_rate : null],
    [
      'Sursa cursului',
      hasConversion
        ? ((
            { frankfurter_ecb: 'BCE · Frankfurter', nexo_csv: 'Extras Nexo' } as Record<
              string,
              string
            >
          )[exchange?.source ?? ''] ??
          exchange?.source ??
          (row.exchange_rate && row.provider === 'ing' ? 'Extras ING' : null))
        : null,
    ],
    [
      'Data cursului',
      hasConversion && exchange?.effective_date ? readableDate(exchange.effective_date) : null,
    ],
    [
      'Conversie inițială estimată',
      hasConversion && exchange?.estimated !== undefined
        ? exchange.estimated
          ? 'Da'
          : 'Nu'
        : null,
    ],
    ...providerFields(details, skip),
  ]
  return fields.filter(([, value]) => value)
})

const linked = computed(() =>
  (transaction.value.details?.linked_transactions ?? []).map(({ original_tx_id, ...details }) => ({
    id: original_tx_id,
    fields: providerFields(details),
  })),
)

async function copyId() {
  copyStatus.value = ''
  try {
    await navigator.clipboard.writeText(transaction.value.original_tx_id)
    copyStatus.value = 'ID copiat.'
  } catch {
    copyStatus.value = 'Selectează ID-ul pentru a-l copia.'
  }
}
</script>

<template>
  <div class="finance-transaction-details">
    <div class="transaction-summary">
      <span class="transaction-summary__icon" aria-hidden="true">
        <img
          v-if="transaction.merchant?.logo_url && failedLogo !== transaction.merchant.logo_url"
          :src="transaction.merchant.logo_url"
          alt=""
          @error="failedLogo = transaction.merchant?.logo_url ?? undefined"
        />
        <svg v-else viewBox="0 0 24 24"><path :d="iconPath" /></svg>
      </span>
      <strong class="transaction-summary__merchant">{{ title }}</strong>
      <span v-if="transaction.category?.name" class="transaction-summary__category">
        {{ transaction.category.name }}
      </span>
      <strong class="transaction-summary__amount" :data-type="transaction.tx_type">
        {{ summaryAmount }}
      </strong>
      <time :datetime="transaction.transaction_date">
        {{ readableDate(transaction.transaction_date, true) }}
      </time>
    </div>

    <dl class="transaction-fields">
      <div v-for="[label, value] in essential" :key="label">
        <dt>{{ label }}</dt>
        <dd>{{ value }}</dd>
      </div>
    </dl>

    <FinanceShoppingListAssociation
      v-if="transaction.tx_type === 'debit' && saveShoppingList"
      :key="transaction.uuid"
      :transaction="transaction"
      :save="saveShoppingList"
      @updated="updatedTransaction = $event"
    />

    <details class="transaction-technical">
      <summary>Detalii tehnice</summary>
      <dl class="transaction-fields">
        <div v-if="transaction.original_tx_id">
          <dt>ID original</dt>
          <dd class="transaction-id">
            <span>{{ transaction.original_tx_id }}</span>
            <button type="button" class="transaction-id__copy" @click="copyId">
              Copiază ID-ul
            </button>
            <span class="transaction-id__status" role="status">{{ copyStatus }}</span>
          </dd>
        </div>
        <div v-for="[label, value] in technical" :key="label">
          <dt>{{ label }}</dt>
          <dd>{{ value }}</dd>
        </div>
      </dl>
      <template v-if="linked.length">
        <h3>Tranzacții tehnice asociate ({{ linked.length }})</h3>
        <ul class="transaction-technical__linked">
          <li v-for="row in linked" :key="row.id">
            <strong>{{ row.id }}</strong>
            <dl class="transaction-fields">
              <div v-for="[label, value] in row.fields" :key="label">
                <dt>{{ label }}</dt>
                <dd>{{ value }}</dd>
              </div>
            </dl>
          </li>
        </ul>
      </template>
    </details>
  </div>
</template>

<style scoped>
.finance-transaction-details {
  overflow-wrap: anywhere;
}

.transaction-summary {
  display: grid;
  justify-items: center;
  gap: 2px;
  padding: 8px;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  text-align: center;
}

.transaction-summary__icon {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border-radius: var(--finance-radius);
  background: var(--finance-background);
  color: var(--finance-accent);
}

.transaction-summary__icon img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}

.transaction-summary__icon svg {
  width: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.transaction-summary__merchant {
  margin-top: 2px;
  font-size: 15px;
  font-weight: 600;
}

.transaction-summary__category,
.transaction-summary time {
  color: var(--finance-muted);
  font-size: 11px;
}

.transaction-summary__amount {
  margin-top: 2px;
  font-size: 25px;
  line-height: 1.2;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.transaction-summary__amount:is([data-type='debit'], [data-type='fee']) {
  color: #b42318;
}

.transaction-summary__amount:is([data-type='credit'], [data-type='refund']) {
  color: var(--finance-credit);
}

@media (prefers-color-scheme: dark) {
  .transaction-summary__amount:is([data-type='debit'], [data-type='fee']) {
    color: #ff938b;
  }
}

.transaction-fields {
  margin: 4px 0 0;
  font-size: 12px;
}

.transaction-fields > div {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 8px;
  align-items: baseline;
  padding: 6px 0;
  border-bottom: 1px solid var(--finance-separator);
}

.transaction-fields dt,
.transaction-id__status {
  color: var(--finance-muted);
}

.transaction-fields dd {
  min-width: 0;
  margin: 0;
  white-space: pre-wrap;
}

.transaction-technical summary {
  align-content: center;
  min-height: 44px;
  font-weight: 500;
  cursor: pointer;
}

.transaction-id {
  display: grid;
  justify-items: start;
  gap: 2px;
}

.transaction-id__copy {
  min-height: 36px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  color: var(--finance-text);
  font: inherit;
  cursor: pointer;
}

.transaction-id__status {
  font-size: 11px;
}

.transaction-technical h3 {
  margin: 10px 0 4px;
  font-size: 12px;
  font-weight: 500;
}

.transaction-technical__linked {
  margin: 0;
  padding: 0;
  list-style: none;
}

.transaction-technical__linked > li + li {
  margin-top: 8px;
}
</style>
