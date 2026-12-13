<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ApiError } from '@/services/api'
import {
  applyFinanceClassification,
  previewFinanceClassification,
  type FinanceClassificationPreview,
  type FinanceRulePreviewGroup,
  type FinanceRulePreviewSelection,
  type TransactionDirection,
  type TransactionType,
} from '@/services/financeApi'

const emit = defineEmits<{ busy: [value: boolean]; applied: [updated: number]; cancel: [] }>()
const request = new AbortController()
const preview = ref<FinanceClassificationPreview>()
const previewScope = ref<string | null>(null)
const choices = ref(new Map<number, { all: boolean; exceptions: Set<string> }>())
const loading = ref(false)
const applying = ref(false)
const confirming = ref(false)
const confirmationCancel = ref<HTMLButtonElement>()
const applyButton = ref<HTMLButtonElement>()
const errorMessage = ref('')
const controlsLocked = computed(() => loading.value || confirming.value || applying.value)

const candidatePage = computed(() => preview.value?.candidates)
const group = computed(() =>
  preview.value?.groups.find(({ id }) => id === candidatePage.value?.rule_id),
)
const selection = computed<FinanceRulePreviewSelection>(() => {
  const result: FinanceRulePreviewSelection = { rule_ids: [], include_uuids: [], exclude_uuids: [] }
  for (const [id, choice] of choices.value) {
    if (choice.all) result.rule_ids.push(id)
    const uuids = choice.all ? result.exclude_uuids : result.include_uuids
    uuids.push(...choice.exceptions)
  }
  return result
})
const previewCurrent = computed(
  () => preview.value && previewScope.value === JSON.stringify(selection.value),
)
const selectedCount = computed(() =>
  previewCurrent.value
    ? (preview.value?.matched ?? 0)
    : (preview.value?.groups ?? []).reduce((count, item) => count + groupSelectionCount(item), 0),
)
const lastPage = computed(() =>
  Math.max(1, Math.ceil((candidatePage.value?.total ?? 0) / (candidatePage.value?.per_page ?? 25))),
)

const typeLabels: Record<TransactionType, string> = {
  credit: 'Încasare',
  refund: 'Retur',
  debit: 'Plată',
  transfer: 'Transfer',
  exchange: 'Schimb valutar',
  fee: 'Comision',
}
const directionLabels: Record<TransactionDirection, string> = {
  incoming: 'Intrare',
  outgoing: 'Ieșire',
}
const numberFormat = new Intl.NumberFormat('ro-RO')
const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'medium', timeZone: 'UTC' })

function money(amount: string, currency: string) {
  const negative = amount.startsWith('-')
  const [whole = '0', fraction = ''] = (negative ? amount.slice(1) : amount).split('.')
  const significant = fraction.replace(/0+$/, '')
  const decimals = currency === 'RON' ? significant.padEnd(2, '0') : significant
  return `${negative ? '−' : ''}${numberFormat.format(BigInt(whole))}${decimals ? `,${decimals}` : ''} ${currency}`
}

function totalsLabel(totals: { amount: string; currency: string }[]) {
  return totals.map(({ amount, currency }) => money(amount, currency)).join(' · ')
}

function classificationLabel(classification: FinanceRulePreviewGroup['proposed']) {
  return `${typeLabels[classification.tx_type]} · ${classification.category_name ?? 'Fără categorie'}`
}

function groupSelectionCount(item: FinanceRulePreviewGroup) {
  if (previewCurrent.value) return item.selected_count
  const choice = choices.value.get(item.id)
  if (!choice) return 0
  return choice.all ? Math.max(0, item.count - choice.exceptions.size) : choice.exceptions.size
}

function isSelected(id: number, uuid: string) {
  const choice = choices.value.get(id)
  return choice ? choice.all !== choice.exceptions.has(uuid) : false
}

function selectRows(id: number, uuids: string[], selected: boolean) {
  const choice = choices.value.get(id) ?? { all: false, exceptions: new Set<string>() }
  for (const uuid of uuids) {
    if (selected === choice.all) choice.exceptions.delete(uuid)
    else choice.exceptions.add(uuid)
  }
  choices.value.set(id, choice)
}

function selectPage(selected: boolean) {
  const current = group.value
  if (current && candidatePage.value) {
    selectRows(
      current.id,
      candidatePage.value.data.map(({ uuid }) => uuid),
      selected,
    )
  }
}

function selectGroup(selected: boolean) {
  if (group.value) choices.value.set(group.value.id, { all: selected, exceptions: new Set() })
}

function changeGroup(event: Event) {
  const id = Number((event.target as HTMLSelectElement).value)
  if (id !== group.value?.id) void loadPreview(1, id)
}

async function loadPreview(page = 1, ruleId: number | null = candidatePage.value?.rule_id ?? null) {
  if (controlsLocked.value) return
  loading.value = true
  errorMessage.value = ''
  const selected = selection.value
  try {
    const result = await previewFinanceClassification(selected, request.signal, page, ruleId)
    if (request.signal.aborted) return
    preview.value = result
    previewScope.value = JSON.stringify(selected)
  } catch {
    if (!request.signal.aborted) errorMessage.value = 'Nu am putut încărca previzualizarea.'
  } finally {
    loading.value = false
  }
}

async function openConfirmation() {
  if (!preview.value?.matched || !previewCurrent.value || controlsLocked.value) return
  confirming.value = true
  await nextTick()
  confirmationCancel.value?.focus()
}

async function cancelConfirmation() {
  confirming.value = false
  await nextTick()
  applyButton.value?.focus()
}

async function confirmApply() {
  const result = preview.value
  if (
    !confirming.value ||
    !result?.matched ||
    !previewCurrent.value ||
    loading.value ||
    applying.value
  )
    return
  confirming.value = false
  applying.value = true
  emit('busy', true)
  errorMessage.value = ''
  const selected = selection.value
  let updated: number | undefined
  try {
    updated = (await applyFinanceClassification(result.preview_token, selected)).updated
  } catch (error) {
    if (error instanceof ApiError && (error.status === 409 || error.errors?.preview_token)) {
      previewScope.value = null
      errorMessage.value =
        'Previzualizarea nu mai este valabilă. Actualizeaz-o înainte de aplicare.'
    } else {
      errorMessage.value = 'Nu am putut aplica regulile. Încearcă din nou.'
    }
  } finally {
    applying.value = false
    emit('busy', false)
  }
  if (updated !== undefined && !request.signal.aborted) emit('applied', updated)
}

onMounted(() => loadPreview())
onBeforeUnmount(() => request.abort())
</script>

<template>
  <div class="finance-dialog finance-rule-preview">
    <p v-if="loading" role="status">Se calculează previzualizarea…</p>
    <template v-if="preview">
      <p class="finance-rule-preview__total" role="status">
        Tranzacții selectate: {{ selectedCount }}
      </p>
      <p v-if="previewCurrent && preview.selected_amounts.length">
        Total selectat: {{ totalsLabel(preview.selected_amounts) }}
      </p>
      <p v-if="preview.conflicts">
        Potriviri ignorate din cauza conflictelor: {{ preview.conflicts }}.
      </p>
      <p v-if="!preview.groups.length">Nu există tranzacții eligibile.</p>
      <template v-else>
        <label class="finance-rule-preview__group-picker">
          Regulă de clasificare
          <select :value="candidatePage?.rule_id" :disabled="controlsLocked" @change="changeGroup">
            <option v-for="item in preview.groups" :key="item.id" :value="item.id">
              {{ item.provider.toUpperCase() }} · {{ directionLabels[item.direction] }} ·
              {{ item.counterparty }} ({{ item.count }})
            </option>
          </select>
        </label>
        <template v-if="group && candidatePage">
          <div class="finance-rule-preview__group">
            <strong>{{ classificationLabel(group.proposed) }}</strong>
            <p>
              {{ groupSelectionCount(group) }} / {{ group.count }} selectate pentru această regulă
            </p>
            <p>{{ totalsLabel(group.totals) }}</p>
            <p>Include tranzacțiile vechi doar dacă știi că nu le-ai clasificat manual.</p>
            <div class="finance-rule-preview__actions">
              <button type="button" :disabled="controlsLocked" @click="selectGroup(true)">
                Selectează toate pentru regulă
              </button>
              <button type="button" :disabled="controlsLocked" @click="selectGroup(false)">
                Deselectează toate pentru regulă
              </button>
            </div>
          </div>
          <div class="finance-rule-preview__actions">
            <button
              type="button"
              :disabled="controlsLocked || !candidatePage.data.length"
              @click="selectPage(true)"
            >
              Selectează pagina
            </button>
            <button
              type="button"
              :disabled="controlsLocked || !candidatePage.data.length"
              @click="selectPage(false)"
            >
              Deselectează pagina
            </button>
          </div>
          <ul class="finance-rule-preview__rows">
            <li v-for="row in candidatePage.data" :key="row.uuid">
              <label>
                <input
                  type="checkbox"
                  :checked="isSelected(group.id, row.uuid)"
                  :disabled="controlsLocked"
                  @change="
                    selectRows(group.id, [row.uuid], ($event.target as HTMLInputElement).checked)
                  "
                />
                <span>
                  <strong>{{ row.counterparty }}</strong>
                  <span
                    >{{ dateFormat.format(new Date(row.transaction_date)) }} ·
                    {{ row.provider.toUpperCase() }} · {{ directionLabels[row.direction] }} ·
                    {{ money(row.amount, row.currency) }}</span
                  >
                  <span
                    >{{ classificationLabel(row.current) }} →
                    {{ classificationLabel(row.proposed) }}</span
                  >
                  <small v-if="row.legacy">Istoric vechi · verifică înainte de includere</small>
                </span>
              </label>
            </li>
          </ul>
          <nav
            v-if="lastPage > 1 || candidatePage.page > 1"
            class="finance-rule-preview__pagination"
            aria-label="Pagini tranzacții"
          >
            <button
              type="button"
              :disabled="controlsLocked || candidatePage.page <= 1"
              @click="loadPreview(candidatePage.page - 1)"
            >
              Pagina anterioară
            </button>
            <span>{{ candidatePage.page }} / {{ lastPage }}</span>
            <button
              type="button"
              :disabled="controlsLocked || candidatePage.page >= lastPage"
              @click="loadPreview(candidatePage.page + 1)"
            >
              Pagina următoare
            </button>
          </nav>
        </template>
      </template>
    </template>
    <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
    <div
      v-if="confirming && preview"
      class="finance-rule-preview__group"
      role="group"
      aria-label="Confirmă aplicarea regulilor"
    >
      <p>
        Vor fi actualizate {{ preview.matched }} tranzacții ·
        {{ totalsLabel(preview.selected_amounts) }}.
      </p>
      <div class="finance-rule-preview__actions">
        <button ref="confirmationCancel" type="button" @click="cancelConfirmation">Anulează</button>
        <button type="button" class="finance-rule-preview__apply" @click="confirmApply">
          Confirmă aplicarea
        </button>
      </div>
    </div>
    <div v-else class="finance-rule-preview__actions">
      <button type="button" :disabled="applying" @click="emit('cancel')">Închide</button>
      <button
        v-if="!previewCurrent"
        type="button"
        :disabled="loading || applying"
        @click="loadPreview(candidatePage?.page ?? 1)"
      >
        Actualizează previzualizarea
      </button>
      <button
        v-if="previewCurrent && preview?.matched"
        ref="applyButton"
        type="button"
        class="finance-rule-preview__apply"
        :disabled="loading || applying"
        @click="openConfirmation"
      >
        {{ applying ? 'Se aplică…' : 'Aplică tranzacțiilor istorice' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.finance-rule-preview,
.finance-rule-preview__group,
.finance-rule-preview__rows label > span,
.finance-rule-preview__group-picker {
  display: grid;
  gap: var(--space-1);
}

.finance-rule-preview {
  gap: var(--space-2);
}

.finance-rule-preview :is(p, ul) {
  margin: 0;
}

.finance-rule-preview__total {
  font-weight: 600;
}

.finance-rule-preview__group {
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  padding: var(--space-2);
  overflow-wrap: anywhere;
}

.finance-rule-preview__rows {
  padding: 0;
  list-style: none;
}

.finance-rule-preview__rows li {
  border-bottom: 1px solid var(--finance-separator);
}

.finance-rule-preview__rows label {
  display: flex;
  min-height: 44px;
  align-items: flex-start;
  gap: var(--space-2);
  padding: var(--space-2) 0;
  overflow-wrap: anywhere;
}

.finance-rule-preview__rows label > span {
  min-width: 0;
}

.finance-rule-preview__rows small {
  color: var(--finance-muted);
}

.finance-rule-preview__actions,
.finance-rule-preview__pagination {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

.finance-rule-preview__pagination {
  align-items: center;
  justify-content: space-between;
}

.finance-rule-preview :is(button, select) {
  min-width: 0;
  min-height: 44px;
  padding: 0 var(--space-2);
  border: 1px solid var(--finance-separator);
  border-radius: var(--finance-radius);
  background: var(--finance-surface);
  color: var(--finance-text);
}

.finance-rule-preview button.finance-rule-preview__apply {
  background: var(--color-primary-strong);
  color: #fff;
}
</style>
