<script setup lang="ts">
import { computed } from 'vue'
import type { FinanceTransaction } from '@/services/financeApi'

const props = defineProps<{ transaction: FinanceTransaction; typeLabel: string }>()

const fields = computed(() => {
  const { transaction: row } = props
  const details = row.details
  const exchange = details?.exchange
  const rows: [string, string | null | undefined][] = [
    ['Destinatar', row.to ?? details?.recipient],
    ['Comerciant clasificat', row.merchant?.name],
    ['Categorie', row.category?.name],
    ['Sumă în RON', row.amount_ron ? `${row.amount_ron} RON` : null],
    ['Sumă originală', `${row.amount} ${row.currency}`],
    ['Tip', props.typeLabel],
    ['Dată (UTC)', row.transaction_date.slice(0, 19).replace('T', ' ')],
    ['Furnizor', row.provider === 'ing' ? 'ING' : 'Nexo'],
    ['ID original', row.original_tx_id],
    ['Descriere originală', details?.description || details?.original_type],
    ['Curs de schimb', row.exchange_rate],
    [
      'Sursa cursului',
      exchange?.source === 'frankfurter_ecb'
        ? 'BCE · Frankfurter'
        : exchange?.source === 'nexo_csv'
          ? 'Extras Nexo'
          : row.exchange_rate && row.provider === 'ing'
            ? 'Extras ING'
            : null,
    ],
    ['Data cursului', exchange?.effective_date],
    [
      'Conversie inițială estimată',
      exchange?.estimated === undefined ? null : exchange.estimated ? 'Da' : 'Nu',
    ],
    ['Comerciant', details?.merchant],
    ['Locație', details?.location],
    ['Terminal', details?.terminal],
    ['Număr autorizare', details?.authorization_number],
    ['Data autorizării', details?.authorization_date],
    ['Note', details?.notes],
  ]
  return rows.filter(([, value]) => value)
})
</script>

<template>
  <div class="finance-transaction-details">
    <dl>
      <template v-for="[label, value] in fields" :key="label">
        <dt>{{ label }}</dt>
        <dd>{{ value }}</dd>
      </template>
    </dl>
    <details v-if="transaction.details?.linked_transactions?.length">
      <summary>
        Tranzacții tehnice asociate ({{ transaction.details.linked_transactions.length }})
      </summary>
      <ul>
        <li v-for="row in transaction.details.linked_transactions" :key="row.original_tx_id">
          <strong v-if="row.original_type">{{ row.original_type }}</strong>
          <span>{{ row.original_tx_id }}</span>
          <span v-if="row.input_amount && row.input_currency"
            >{{ row.input_amount }} {{ row.input_currency }}</span
          >
          <span v-if="row.output_amount && row.output_currency"
            >{{ row.output_amount }} {{ row.output_currency }}</span
          >
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
dl {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 6px 12px;
  margin: 0;
  overflow-wrap: anywhere;
}

dt {
  color: var(--finance-muted);
}

dd {
  margin: 0;
  white-space: pre-wrap;
}

details {
  margin-top: 12px;
  border-top: 1px solid var(--finance-separator);
}

summary {
  align-content: center;
  min-height: 44px;
  cursor: pointer;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  display: grid;
  gap: 2px;
  padding: 6px 0;
  border-top: 1px solid var(--finance-separator);
  overflow-wrap: anywhere;
}
</style>
