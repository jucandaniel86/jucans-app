<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import AppModal from '@/components/app/AppModal.vue'
import AppImageInput from '@/components/ui/AppImageInput.vue'
import { ApiError } from '@/services/api'
import {
  getFinanceCatalog,
  saveFinanceCategory,
  saveFinanceMerchant,
  type FinanceCatalog,
  type FinanceCategory,
  type FinanceMerchant,
  type ExpenseGroup,
} from '@/services/financeApi'
import { useFinanceStatisticsStore } from '@/stores/financeStatistics'
import { useNotificationStore } from '@/stores/notifications'
import { categoryIcons } from './categoryIcons'

const notifications = useNotificationStore()
const statistics = useFinanceStatisticsStore()
const catalog = ref<FinanceCatalog>()
const section = ref<'categories' | 'merchants'>('categories')
const editing = ref(false)
const busy = ref(false)
const loadError = ref('')
const error = ref('')
const id = ref<number | null>(null)
const form = reactive({
  name: '',
  icon: 'tag',
  color: '#657389',
  expense_group: 'living' as ExpenseGroup,
  category_id: null as number | null,
  aliases: '',
})
const logo = ref<File | null>(null)
const existingLogo = ref<string | null>(null)
const preview = ref<string | null>(null)
const removeLogo = ref(false)
const sectionLabel = computed(() => (section.value === 'categories' ? 'Categorie' : 'Comerciant'))
const expenseGroups: Record<ExpenseGroup, string> = {
  living: 'Living Expenses',
  loan: 'Loan Repayments',
  tax: 'Taxes & Duties',
  family: 'Family Transfers',
  fee: 'Bank Fees',
}

async function load() {
  loadError.value = ''
  try {
    catalog.value = await getFinanceCatalog()
  } catch {
    loadError.value = 'Nu am putut încărca catalogul Finance.'
  }
}

function resetPreview() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = null
}

function open(item?: FinanceCategory | FinanceMerchant) {
  resetPreview()
  logo.value = null
  removeLogo.value = false
  id.value = item?.id ?? null
  form.name = item?.name ?? ''
  form.icon = item && 'icon' in item ? item.icon : 'tag'
  form.color = item && 'color' in item ? item.color : '#657389'
  form.expense_group = item && 'expense_group' in item ? (item.expense_group ?? 'living') : 'living'
  form.category_id = item && 'category_id' in item ? item.category_id : null
  form.aliases = item && 'aliases' in item ? (item.aliases ?? []).join('\n') : ''
  existingLogo.value = item && 'logo_url' in item ? item.logo_url : null
  error.value = ''
  editing.value = true
}

function chooseLogo(file: File) {
  resetPreview()
  logo.value = file
  removeLogo.value = false
  preview.value = URL.createObjectURL(file)
}

function clearLogo() {
  resetPreview()
  logo.value = null
  removeLogo.value = true
}

function close() {
  if (busy.value) return
  resetPreview()
  editing.value = false
}

async function save() {
  if (busy.value || !catalog.value) return
  busy.value = true
  error.value = ''
  try {
    if (section.value === 'categories') {
      const saved = await saveFinanceCategory(id.value, {
        name: form.name,
        icon: form.icon,
        color: form.color,
        expense_group: form.expense_group,
      })
      catalog.value.categories = [
        ...catalog.value.categories.filter((item) => item.id !== saved.id),
        saved,
      ].sort((a, b) => a.name.localeCompare(b.name))
    } else {
      const data = new FormData()
      data.set('name', form.name)
      data.set('category_id', String(form.category_id ?? ''))
      const aliases = [
        ...new Set(
          form.aliases
            .split(/\r?\n/)
            .map((alias) => alias.trim())
            .filter(Boolean),
        ),
      ]
      if (!aliases.length) data.set('aliases', '')
      else aliases.forEach((alias) => data.append('aliases[]', alias))
      if (logo.value) data.set('logo', logo.value)
      if (removeLogo.value) data.set('remove_logo', '1')
      const saved = await saveFinanceMerchant(id.value, data)
      catalog.value.merchants = [
        ...catalog.value.merchants.filter((item) => item.id !== saved.id),
        saved,
      ].sort((a, b) => a.name.localeCompare(b.name))
    }
    statistics.invalidate()
    editing.value = false
    resetPreview()
    notifications.success('Modificările au fost salvate.')
  } catch (failure) {
    error.value =
      failure instanceof ApiError
        ? Object.values(failure.errors).flat().join(' ') || failure.message
        : 'Nu am putut salva modificările.'
  } finally {
    busy.value = false
  }
}

onMounted(load)
onBeforeUnmount(resetPreview)
</script>

<template>
  <section class="finance finance-admin">
    <header class="finance__header">
      <h1>Catalog Finance</h1>
      <button v-if="catalog" type="button" class="finance__action" @click="open()">Adaugă</button>
    </header>
    <div class="finance-admin__tabs" role="group" aria-label="Secțiuni catalog">
      <button
        class="finance__action"
        type="button"
        :aria-pressed="section === 'categories'"
        @click="section = 'categories'"
      >
        Categorii
      </button>
      <button
        class="finance__action"
        type="button"
        :aria-pressed="section === 'merchants'"
        @click="section = 'merchants'"
      >
        Comercianți
      </button>
    </div>
    <div v-if="loadError">
      <p role="alert">{{ loadError }}</p>
      <button class="finance__action" type="button" @click="load">Încearcă din nou</button>
    </div>
    <p v-else-if="!catalog" role="status">Se încarcă…</p>
    <template v-else>
      <ul v-if="section === 'categories'" class="finance-admin__rows">
        <li v-for="category in catalog.categories" :key="category.id">
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true" :style="{ color: category.color }">
              <path :d="categoryIcons[category.icon]" />
            </svg>
            {{ category.name }}
          </span>
          <button class="finance__action" type="button" @click="open(category)">Editează</button>
        </li>
      </ul>
      <ul v-else class="finance-admin__rows">
        <li v-for="merchant in catalog.merchants" :key="merchant.id">
          <span
            ><img v-if="merchant.logo_url" :src="merchant.logo_url" alt="" />{{
              merchant.name
            }}</span
          >
          <button class="finance__action" type="button" @click="open(merchant)">Editează</button>
        </li>
      </ul>
    </template>
    <AppModal :model-value="editing" :title="sectionLabel" @update:model-value="close">
      <form class="finance-dialog finance-dialog__form" @submit.prevent="save">
        <label
          >Nume<input v-model.trim="form.name" maxlength="255" required :disabled="busy"
        /></label>
        <template v-if="section === 'categories'">
          <label
            >Pictogramă
            <select v-model="form.icon" :disabled="busy">
              <option v-for="icon in Object.keys(categoryIcons)" :key="icon" :value="icon">
                {{ icon }}
              </option>
            </select>
          </label>
          <label>Culoare<input v-model="form.color" type="color" :disabled="busy" /></label>
          <label
            >Grup de cheltuieli
            <select v-model="form.expense_group" :disabled="busy">
              <option v-for="(label, value) in expenseGroups" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
          </label>
        </template>
        <template v-else>
          <label
            >Categorie
            <select v-model="form.category_id" required :disabled="busy">
              <option :value="null" disabled>Alege o categorie</option>
              <option
                v-for="category in catalog?.categories"
                :key="category.id"
                :value="category.id"
              >
                {{ category.name }}
              </option>
            </select>
          </label>
          <label
            >Aliasuri, câte unul pe rând. Folosește * la final pentru prefix.
            <textarea v-model="form.aliases" rows="3" :disabled="busy"></textarea>
          </label>
          <AppImageInput
            label="Siglă (opțional)"
            alt-text="Previzualizare siglă"
            hint="PNG, JPG sau WebP, maximum 2 MB"
            :preview-url="preview ?? (removeLogo ? null : existingLogo)"
            :has-image="!!(preview || (!removeLogo && existingLogo))"
            :disabled="busy"
            @select="chooseLogo"
            @remove="clearLogo"
          />
        </template>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="finance__action finance-import__submit" type="submit" :disabled="busy">
          Salvează
        </button>
      </form>
    </AppModal>
  </section>
</template>

<style scoped src="./finance.css"></style>
<style scoped>
.finance-admin__tabs,
.finance-admin__rows span {
  display: flex;
  align-items: center;
  gap: 8px;
}

.finance-admin__tabs button[aria-pressed='true'] {
  color: var(--finance-accent);
  font-weight: 600;
}

.finance-admin__rows {
  padding: 0;
  list-style: none;
}

.finance-admin__rows li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid var(--finance-separator);
  font-size: 13px;
}

.finance-admin__rows :is(svg, img) {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  object-fit: contain;
}

.finance-dialog :deep(.recipe-image-input__preview) {
  max-width: 72px;
}
</style>
