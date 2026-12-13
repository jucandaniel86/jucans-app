<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '@/components/ui/AppButton.vue'
import {
  getTransactionShoppingListSuggestions,
  type FinanceShoppingList,
  type FinanceTransaction,
} from '@/services/financeApi'

const props = defineProps<{
  transaction: FinanceTransaction
  save: (listId: number | null) => Promise<FinanceTransaction | undefined>
}>()
const emit = defineEmits<{ updated: [transaction: FinanceTransaction] }>()

const pickerOpen = ref(false)
const lists = ref<FinanceShoppingList[]>([])
const nextPage = ref<number | null>(1)
const loading = ref(false)
const loadError = ref(false)
const saveError = ref('')
const saving = ref(false)
let request: AbortController | undefined
const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long' })

function name(list: FinanceShoppingList) {
  return list.name?.trim() || 'Listă de cumpărături #' + list.id
}

function closureDate(list: FinanceShoppingList) {
  const date = list.closed_at ? new Date(list.closed_at) : null
  return date && !Number.isNaN(date.getTime())
    ? dateFormat.format(date)
    : 'Dată de închidere indisponibilă'
}

async function loadSuggestions() {
  const page = nextPage.value
  if (!pickerOpen.value || loading.value || page === null) return

  const controller = new AbortController()
  request = controller
  loading.value = true
  loadError.value = false
  try {
    const result = await getTransactionShoppingListSuggestions(
      props.transaction.uuid,
      page,
      controller.signal,
    )
    if (controller.signal.aborted) return
    const existing = new Set(lists.value.map((list) => list.id))
    lists.value.push(...result.data.filter((list) => !existing.has(list.id)))
    nextPage.value = result.links.next ? page + 1 : null
  } catch {
    if (!controller.signal.aborted) loadError.value = true
  } finally {
    if (request === controller) {
      request = undefined
      loading.value = false
    }
  }
}

function openPicker() {
  pickerOpen.value = true
  saveError.value = ''
  if (nextPage.value === 1) void loadSuggestions()
}

function closePicker() {
  request?.abort()
  request = undefined
  loading.value = false
  pickerOpen.value = false
  saveError.value = ''
}

async function selectList(id: number | null) {
  if (saving.value) return
  saving.value = true
  saveError.value = ''
  try {
    const updated = await props.save(id)
    if (updated) {
      emit('updated', updated)
      closePicker()
    }
  } catch {
    saveError.value =
      id === null
        ? 'Nu am putut elimina asocierea. Încearcă din nou.'
        : 'Nu am putut asocia lista. Verifică dacă mai ai acces la ea sau încearcă din nou.'
  } finally {
    saving.value = false
  }
}

onBeforeUnmount(() => request?.abort())
</script>

<template>
  <section class="finance-shopping-link" aria-label="Listă de cumpărături">
    <h3>Listă de cumpărături</h3>
    <template v-if="transaction.shopping_list">
      <strong>{{ name(transaction.shopping_list) }}</strong>
      <small>{{ closureDate(transaction.shopping_list) }}</small>
      <div v-if="!pickerOpen" class="finance-shopping-link__actions">
        <RouterLink
          :to="{ name: 'shopping-list-detail', params: { id: transaction.shopping_list.id } }"
        >
          Deschide lista
        </RouterLink>
        <AppButton variant="secondary" :disabled="saving" @click="openPicker"
          >Schimbă lista</AppButton
        >
        <AppButton variant="secondary" :disabled="saving" @click="selectList(null)"
          >Elimină asocierea</AppButton
        >
      </div>
    </template>
    <AppButton v-else-if="!pickerOpen" variant="secondary" :disabled="saving" @click="openPicker">
      Asociază listă de cumpărături
    </AppButton>

    <div
      v-if="pickerOpen"
      class="finance-shopping-link__picker"
      role="group"
      aria-label="Liste de cumpărături închise"
    >
      <ul v-if="lists.length">
        <li v-for="list in lists" :key="list.id">
          <div>
            <strong>{{ name(list) }}</strong>
            <small>{{ closureDate(list) }}</small>
          </div>
          <small v-if="list.id === transaction.shopping_list?.id">Asociată</small>
          <AppButton
            v-else
            variant="secondary"
            :disabled="saving"
            :aria-label="`Asociază lista ${name(list)}`"
            @click="selectList(list.id)"
          >
            Asociază
          </AppButton>
        </li>
      </ul>
      <p v-if="loading" role="status">Se încarcă listele…</p>
      <p v-else-if="loadError" role="alert">Nu am putut încărca listele.</p>
      <p v-else-if="!lists.length">Nu există liste închise disponibile.</p>

      <div class="finance-shopping-link__actions">
        <AppButton
          v-if="nextPage !== null && !loading"
          variant="secondary"
          :disabled="saving"
          @click="loadSuggestions"
        >
          {{ loadError ? 'Încearcă din nou' : 'Încarcă mai multe' }}
        </AppButton>
        <AppButton variant="secondary" :disabled="saving" @click="closePicker">Anulează</AppButton>
      </div>
    </div>
    <p v-if="saving" role="status">Se salvează asocierea…</p>
    <p v-if="saveError" class="finance-shopping-link__error" role="alert">{{ saveError }}</p>
  </section>
</template>

<style scoped>
.finance-shopping-link {
  display: grid;
  justify-items: start;
  gap: 2px;
  padding: 6px 0;
  border-bottom: 1px solid var(--finance-separator);
}

.finance-shopping-link h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.finance-shopping-link strong {
  font-size: 12px;
  font-weight: 500;
}

.finance-shopping-link small {
  color: var(--finance-muted);
  font-size: 11px;
}

.finance-shopping-link__picker {
  width: 100%;
}

.finance-shopping-link__picker ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.finance-shopping-link__picker li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
  border-bottom: 1px solid var(--finance-separator);
}

.finance-shopping-link__picker li div {
  display: grid;
  min-width: 0;
}

.finance-shopping-link__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0 6px;
}

.finance-shopping-link :is(.app-button, a) {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--finance-radius);
  background: transparent;
  color: var(--finance-accent);
  font-size: 12px;
  font-weight: 500;
}

.finance-shopping-link__error {
  color: var(--color-error);
}
</style>
