<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import ShoppingExpenseForm from '@/components/shopping/ShoppingExpenseForm.vue'
import type { ShoppingExpenseInput } from '@/types/shopping'
import ShoppingItemGroups from '@/components/shopping/ShoppingItemGroups.vue'
import ShoppingListQuickAdd from '@/components/shopping/ShoppingListQuickAdd.vue'
import ShoppingListTabs from '@/components/shopping/ShoppingListTabs.vue'
import ShoppingListRecipes from '@/components/shopping/ShoppingListRecipes.vue'
import ShoppingListSharing from '@/components/shopping/ShoppingListSharing.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import { useAuthStore } from '@/stores/auth'
import { shoppingApi } from '@/services/shoppingApi'
import { useFoodUnitsStore } from '@/stores/foodUnits'
import { exportShoppingListText } from '@/utils/shoppingExport'
import { useNotificationStore } from '@/stores/notifications'
import { actionErrorMessage } from '@/utils/actionError'
import type { ActiveShoppingList, ShoppingListSummary, ShoppingListTab } from '@/types/shopping'
import {
  shoppingListCreatorLabel,
  shoppingListName,
  shoppingListVisibilityLabel,
} from '@/utils/shoppingPresentation'

const shopping = useActiveShoppingListStore()
const auth = useAuthStore()
const notifications = useNotificationStore()
const tab = ref<ShoppingListTab>('shopping')
const panelId = useId()
const content = ref<HTMLElement | null>(null)
const route = useRoute()
const router = useRouter()
const detail = ref<ActiveShoppingList | null>(null)
const foodUnits = useFoodUnitsStore()
const detailLoading = ref(false)
const detailError = ref('')
const exporting = ref(false)
const sharingBusy = ref(false)
const confirmDialog = ref<HTMLDialogElement | null>(null)
const actionsMenu = ref<HTMLDetailsElement | null>(null)
const withCost = ref(false)
const expenseForm = ref<InstanceType<typeof ShoppingExpenseForm> | null>(null)
let request = 0
const list = computed(() =>
  !route.params.id || Number(route.params.id) === shopping.list?.id ? shopping.list : detail.value,
)
const backRoute = computed(() =>
  route.params.id
    ? list.value?.status === 'closed'
      ? 'shopping-history'
      : 'shopping-lists'
    : 'home',
)
const readonly = computed(
  () =>
    list.value?.status === 'closed' ||
    Boolean(route.params.id && (shopping.error || list.value?.id !== shopping.list?.id)),
)
const units = computed(() => foodUnits.data)
const loading = computed(() => detailLoading.value || (!route.params.id && shopping.loading))
const error = computed(() => (route.params.id ? detailError.value : shopping.error))
const creatorLabel = computed(() => {
  const current = list.value
  if (!current) return ''
  const creator = shoppingListCreatorLabel(current)
  return current.status === 'open' && !current.name ? `${creator} · #${current.id}` : creator
})
const visibilityIcons = { private: '🔒', shared: '👥', public: '🌐' }
const productTabs = computed(() => list.value?.status === 'open')
const totalItems = computed(() => list.value?.items.length ?? 0)
const purchasedItems = computed(
  () => list.value?.items.filter(({ is_checked }) => is_checked).length ?? 0,
)
const completion = computed(() =>
  totalItems.value ? Math.floor((purchasedItems.value / totalItems.value) * 100) : 0,
)
const productFilter = computed(() =>
  productTabs.value && tab.value !== 'recipes' ? tab.value : undefined,
)
const hasVisibleProducts = computed(() => {
  if (productFilter.value === 'purchased') return purchasedItems.value > 0
  if (productFilter.value === 'shopping') return purchasedItems.value < totalItems.value
  return totalItems.value > 0
})
const canEdit = computed(() => list.value && !readonly.value && !loading.value && !error.value)
const canClose = computed(
  () => !loading.value && !error.value && list.value?.status === 'open' && list.value.is_creator,
)
const checking = computed(() => Object.keys(shopping.pendingChecks).length > 0)

async function loadList(force = false): Promise<void> {
  const sequence = ++request
  detailError.value = ''
  detail.value = null
  detailLoading.value = false
  sharingBusy.value = false
  tab.value = 'shopping'
  withCost.value = false
  closeActions()
  confirmDialog.value?.close()
  if (!route.params.id) {
    await shopping.load(force)
    return
  }
  const id = Number(route.params.id)
  if (!Number.isInteger(id) || id < 1) {
    detailError.value = 'Lista nu este validă.'
    return
  }
  detailLoading.value = true
  try {
    await shopping.waitForLoad()
    if (sequence !== request) return
    if (shopping.list?.id === id) return
    const response = await shoppingApi.getList(id)
    if (sequence !== request) return
    detail.value = response.data
    if (response.data.status === 'open' && shopping.list?.id === id) {
      shopping.updateSummary(response.data)
      shopping.list = response.data
    }
    if (response.data.items.length) await foodUnits.load().catch(() => undefined)
  } catch (failure) {
    if (sequence === request) {
      shopping.forgetUnavailable(id, failure)
      detailError.value = 'Nu am putut încărca lista de cumpărături. Încearcă din nou.'
    }
  } finally {
    if (sequence === request) detailLoading.value = false
  }
}

function updateSharing(summary: ShoppingListSummary): void {
  if (detail.value?.id === summary.id) detail.value = { ...detail.value, ...summary }
  shopping.updateSummary(summary)
}
async function exportList(): Promise<void> {
  if (!list.value || exporting.value) return
  closeActions(true)
  exporting.value = true
  try {
    const result = await exportShoppingListText(list.value.id)
    if (result === 'empty') notifications.info('Nu mai sunt produse de cumpărat.')
  } catch (failure) {
    notifications.error(actionErrorMessage(failure, 'Nu am putut exporta lista. Încearcă din nou.'))
  } finally {
    exporting.value = false
  }
}
async function useList(): Promise<void> {
  if (!detail.value || detail.value.status !== 'open') return
  detailError.value = ''
  try {
    await shopping.selectList(detail.value.id)
  } catch (failure) {
    notifications.error(actionErrorMessage(failure, 'Nu am putut selecta lista. Încearcă din nou.'))
  }
}

async function leaveList(): Promise<void> {
  const target = list.value
  const sequence = request
  if (!target?.is_shared_with_me || target.is_creator || shopping.busy || sharingBusy.value) return
  closeActions(true)
  const confirmed = await notifications.confirm({
    title: 'Părăsești lista?',
    message: 'Lista rămâne disponibilă proprietarului și celorlalți participanți.',
    confirmText: 'Părăsește lista',
    cancelText: 'Renunță',
  })
  if (!confirmed || sequence !== request || list.value?.id !== target.id) return
  try {
    await shopping.leaveList(target)
    if (sequence !== request) return
    request++
    detail.value = null
    notifications.success('Ai părăsit lista de cumpărături.')
    await router.replace({ name: 'shopping-lists' })
  } catch (failure) {
    notifications.error(actionErrorMessage(failure, 'Nu am putut părăsi lista. Încearcă din nou.'))
  }
}

async function closeList(): Promise<void> {
  const sequence = request
  const target = list.value
  if (
    !target ||
    !canClose.value ||
    sharingBusy.value ||
    shopping.removalBlocked ||
    shopping.removingRecipeId !== null
  )
    return
  let expense: Omit<ShoppingExpenseInput, 'close_list'> | undefined
  if (withCost.value) {
    const input = expenseForm.value?.input()
    if (!input) return
    expense = input
  }
  try {
    await shopping.closeList(target, expense)
    if (sequence !== request) return
    notifications.success(
      expense ? 'Lista a fost închisă și costul înregistrat.' : 'Lista a fost închisă.',
    )
    confirmDialog.value?.close()
    await router.push({ name: 'shopping-lists' })
  } catch (failure) {
    if (expense) {
      expenseForm.value?.showError(failure)
    } else
      notifications.error(
        actionErrorMessage(failure, 'Nu am putut închide lista. Încearcă din nou.'),
      )
  }
}
function openCloseDialog(): void {
  confirmDialog.value?.showModal()
}
function closeActions(restoreFocus = false): void {
  const menu = actionsMenu.value
  if (!menu?.open) return
  menu.open = false
  if (restoreFocus) menu.querySelector('summary')?.focus({ preventScroll: true })
}
function openSharing(open: () => void): void {
  closeActions(true)
  open()
}
function dismissActions(event: PointerEvent): void {
  if (event.target instanceof Node && !actionsMenu.value?.contains(event.target)) closeActions()
}
function onActionsFocusOut(event: FocusEvent): void {
  if (event.relatedTarget instanceof Node && !actionsMenu.value?.contains(event.relatedTarget))
    closeActions()
}
onMounted(() => document.addEventListener('pointerdown', dismissActions))
onBeforeUnmount(() => {
  request++
  document.removeEventListener('pointerdown', dismissActions)
})
watch(
  [() => route.params.id, () => auth.sessionRevision, () => auth.user?.id],
  () => void loadList(),
  { immediate: true },
)
watch(tab, () => {
  if (content.value) content.value.scrollTop = 0
})
</script>

<template>
  <section class="shopping-list" :aria-busy="loading">
    <header class="shopping-list__header">
      <div class="shopping-list__title-row">
        <RouterLink
          class="shopping-list__dismiss"
          :to="{ name: backRoute }"
          aria-label="Înapoi"
          title="Înapoi"
        >
          <span aria-hidden="true">‹</span>
        </RouterLink>
        <div class="shopping-list__identity">
          <h1>{{ list ? shoppingListName(list) : 'Lista de cumpărături' }}</h1>
          <div v-if="!loading && !error && list" class="shopping-list__meta">
            <span
              v-if="list.visibility"
              class="shopping-list__status"
              role="img"
              :aria-label="shoppingListVisibilityLabel(list)"
              :title="shoppingListVisibilityLabel(list)"
              >{{ visibilityIcons[list.visibility] }}</span
            >
            <span
              v-if="list.status === 'closed' || !readonly"
              class="shopping-list__status shopping-list__status--context"
              role="img"
              :aria-label="list.status === 'closed' ? 'Închisă' : 'Lista curentă'"
              :title="list.status === 'closed' ? 'Închisă' : 'Lista curentă'"
              >{{ list.status === 'closed' ? '■' : '✓' }}</span
            >
            <span class="shopping-list__creator">{{ creatorLabel }}</span>
          </div>
        </div>
        <details
          v-if="!loading"
          ref="actionsMenu"
          class="shopping-list__menu"
          @keydown.esc.stop.prevent="closeActions(true)"
          @focusout="onActionsFocusOut"
        >
          <summary aria-label="Acțiuni listă" title="Acțiuni listă">
            <span aria-hidden="true">⋯</span>
          </summary>
          <div class="shopping-list__menu-actions">
            <RouterLink :to="{ name: 'shopping-history' }" @click="closeActions()"
              >Istoric cumpărături</RouterLink
            >
            <RouterLink :to="{ name: 'shopping-lists' }" @click="closeActions()"
              >Liste de cumpărături</RouterLink
            >
            <ShoppingListSharing
              v-if="!error && list?.is_creator"
              :key="list.id"
              :list="list"
              :disabled="shopping.removalBlocked || shopping.removingRecipeId !== null"
              @updated="updateSharing"
              @busy="sharingBusy = $event"
            >
              <template #trigger="{ open, disabled }">
                <button
                  type="button"
                  :disabled="disabled"
                  aria-haspopup="dialog"
                  @click="openSharing(open)"
                >
                  Partajare
                </button>
              </template>
            </ShoppingListSharing>
            <button v-if="!error && list" type="button" :disabled="exporting" @click="exportList">
              Export
            </button>
            <button
              v-if="!error && list?.is_shared_with_me && !list.is_creator"
              class="shopping-list__leave"
              type="button"
              :disabled="shopping.busy || sharingBusy"
              @click="leaveList"
            >
              Părăsește lista
            </button>
          </div>
        </details>
      </div>
      <div
        v-if="!loading && !error && list"
        class="shopping-list__progress"
        :class="{ 'shopping-list__progress--complete': completion === 100 }"
      >
        <div class="shopping-list__progress-label" aria-hidden="true">
          <span
            ><strong>{{ purchasedItems }}</strong> din {{ totalItems }} cumpărate</span
          >
          <strong>{{ completion }}%</strong>
        </div>
        <div
          class="shopping-list__track"
          role="progressbar"
          aria-label="Progres cumpărături"
          :aria-valuenow="completion"
          :aria-valuetext="`${purchasedItems} din ${totalItems} produse cumpărate · ${completion}%`"
        >
          <span :style="{ transform: `scaleX(${completion / 100})` }" />
        </div>
      </div>
      <p
        v-if="list?.status === 'open' && readonly && !loading"
        class="shopping-list__use"
        role="status"
      >
        <AppButton
          variant="secondary"
          :disabled="shopping.busy || shopping.loading"
          @click="useList"
          >Folosește lista</AppButton
        >
      </p>
    </header>

    <ShoppingListTabs
      v-if="list && !loading && !error"
      v-model="tab"
      :items-count="totalItems"
      :purchased-count="productTabs ? purchasedItems : undefined"
      :recipes-count="list.recipes_count"
      :panel-id="panelId"
    />
    <div
      ref="content"
      :id="panelId"
      class="shopping-list__items"
      data-shopping-detail-items
      :role="list && !loading && !error ? 'tabpanel' : 'region'"
      :aria-labelledby="list && !loading && !error ? `${panelId}-${tab}` : undefined"
      tabindex="0"
    >
      <div v-if="loading" class="shopping-list__loading" role="status">
        <p>Se încarcă lista…</p>
        <span v-for="row in 5" :key="row" aria-hidden="true" />
      </div>
      <div v-else-if="error" class="shopping-list__state" role="alert">
        <p>{{ error }}</p>
        <AppButton variant="secondary" @click="loadList(true)">Încearcă din nou</AppButton>
      </div>
      <ShoppingListRecipes
        v-else-if="list && tab === 'recipes'"
        :list="list"
        :readonly="readonly"
      />
      <div v-else-if="!list" class="shopping-list__state">
        <h2>{{ shopping.selectionRequired ? 'Alege lista curentă.' : 'Nu ai liste deschise.' }}</h2>
        <RouterLink :to="{ name: 'shopping-lists' }">Liste de cumpărături</RouterLink>
      </div>
      <div v-else-if="!totalItems" class="shopping-list__state">
        <h2>Lista de cumpărături este goală.</h2>
        <p>Adaugă rețete în listă din pagina unei rețete.</p>
        <RouterLink :to="{ name: 'recipes' }">Vezi rețetele</RouterLink>
      </div>
      <div v-else-if="!hasVisibleProducts" class="shopping-list__state">
        <p>
          {{
            tab === 'purchased' ? 'Niciun produs cumpărat.' : 'Toate produsele au fost cumpărate.'
          }}
        </p>
      </div>
      <ShoppingItemGroups
        v-else
        :items="list.items"
        :units="units"
        :readonly="readonly"
        :filter="productFilter"
      />
    </div>
    <footer v-if="canEdit || canClose" class="shopping-list__actions">
      <ShoppingListQuickAdd v-if="canEdit && tab !== 'recipes'" />
      <AppButton
        v-if="canClose"
        class="shopping-list__close"
        variant="secondary"
        :disabled="sharingBusy || shopping.removalBlocked || shopping.removingRecipeId !== null"
        @click="openCloseDialog"
        >Închide lista</AppButton
      >
    </footer>
    <dialog
      ref="confirmDialog"
      class="shopping-list__dialog"
      aria-labelledby="close-list-title"
      @cancel="shopping.closing && $event.preventDefault()"
    >
      <form novalidate @submit.prevent="closeList">
        <h2 id="close-list-title">Închide lista?</h2>
        <p>Lista va fi mutată în istoric și nu va mai putea fi modificată.</p>
        <label class="shopping-list__cost-option">
          <input v-model="withCost" type="checkbox" :disabled="shopping.closing" />
          Închide lista și adaugă cost
        </label>
        <ShoppingExpenseForm
          ref="expenseForm"
          :key="list?.id ?? 'none'"
          v-show="withCost"
          :active="withCost"
          :disabled="shopping.closing"
        />
        <div>
          <AppButton
            variant="secondary"
            :disabled="shopping.closing"
            @click="confirmDialog?.close()"
            >Anulează</AppButton
          ><AppButton
            type="submit"
            :loading="shopping.closing"
            :disabled="
              checking ||
              (withCost && expenseForm?.loading) ||
              shopping.addingItem ||
              shopping.addingRecipe ||
              shopping.removingRecipeId !== null
            "
            >{{ withCost ? 'Închide lista și adaugă cost' : 'Închide lista' }}</AppButton
          >
        </div>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.shopping-list {
  --shopping-divider: #e6eaed;
  --shopping-section: #f4f6f7;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--color-surface);
}
.shopping-list__header {
  flex-shrink: 0;
}
.shopping-list__title-row {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.shopping-list__identity {
  flex: 1;
  min-width: 0;
}
.shopping-list__identity h1 {
  margin: 0;
  font-size: 1.2rem;
  line-height: 1.15;
  overflow-wrap: anywhere;
}
.shopping-list__dismiss,
.shopping-list__menu summary {
  display: grid;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  place-items: center;
  border-radius: 4px;
  color: var(--color-primary-strong);
  font-size: 1.6rem;
  line-height: 1;
  text-decoration: none;
}
.shopping-list__dismiss {
  font-size: 1.9rem;
}
.shopping-list__menu {
  position: relative;
}
.shopping-list__menu summary {
  cursor: pointer;
  list-style: none;
}
.shopping-list__menu summary::-webkit-details-marker {
  display: none;
}
.shopping-list__menu[open] summary {
  background: var(--color-primary-soft);
}
.shopping-list__menu-actions {
  position: absolute;
  z-index: 4;
  top: 100%;
  right: 0;
  min-width: 168px;
  max-width: 70vw;
  padding: var(--space-1);
  border: 1px solid var(--shopping-divider);
  border-radius: 6px;
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
}
.shopping-list__menu-actions :is(button, a) {
  text-decoration: none;
  align-content: center;
  display: block;
  width: 100%;
  min-height: 44px;
  padding: var(--space-1) var(--space-3);
  border: 0;
  border-radius: 4px;
  color: var(--color-text);
  background: transparent;
  font-size: 0.85rem;
  font-weight: 650;
  text-align: start;
  cursor: pointer;
}
.shopping-list__menu-actions .shopping-list__leave {
  color: var(--color-error);
}
.shopping-list__menu-actions button:disabled {
  opacity: 0.58;
  cursor: not-allowed;
}
@media (hover: hover) and (pointer: fine) {
  .shopping-list__dismiss:hover,
  .shopping-list__menu summary:hover,
  .shopping-list__menu-actions button:not(:disabled):hover {
    background: var(--shopping-section);
  }
}
.shopping-list__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  margin-top: var(--space-1);
  color: var(--color-text-muted);
  font-size: 0.75rem;
  line-height: 1.2;
}
.shopping-list__creator {
  min-width: 0;
  overflow-wrap: anywhere;
}
.shopping-list__status {
  display: inline-grid;
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  place-items: center;
  font-size: 0.75rem;
  line-height: 1;
}
.shopping-list__status--context {
  border-radius: 50%;
  color: var(--color-primary-strong);
  background: var(--color-primary-soft);
  font-size: 0.65rem;
  font-weight: 800;
}
.shopping-list__status--context[aria-label='Închisă'] {
  color: var(--color-text-muted);
  background: var(--shopping-section);
}
.shopping-list__progress {
  --shopping-progress-color: var(--color-primary-strong);
  display: grid;
  gap: var(--space-1);
  padding: var(--space-2) 0;
}
.shopping-list__progress--complete {
  --shopping-progress-color: var(--color-success);
}
.shopping-list__progress-label {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  color: var(--color-text-muted);
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
.shopping-list__progress-label strong {
  color: var(--shopping-progress-color);
}
.shopping-list__track {
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--shopping-divider);
}
.shopping-list__track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--shopping-progress-color);
  transform-origin: left center;
  transition:
    transform 200ms ease,
    background-color 200ms ease;
}
.shopping-list__use {
  margin: 0 0 var(--space-1);
}
.shopping-list__use :deep(.app-button) {
  min-height: 44px;
  padding: 0 var(--space-3);
  border-radius: 6px;
}
.shopping-list__items {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.shopping-list__items:focus-visible {
  outline-offset: -2px;
}
.shopping-list__items :deep(.shopping-groups) {
  gap: var(--space-1);
}
.shopping-list__items :deep(.shopping-list__group h2) {
  min-height: 28px;
  padding: var(--space-1) var(--space-2);
  border: 0;
  color: var(--color-text-muted);
  background: var(--shopping-section);
  font-size: 0.8rem;
  text-transform: none;
}
.shopping-list__items :deep(.shopping-list__group h2 span) {
  font-size: 0.9rem;
}
.shopping-list__items :deep(.shopping-item + .shopping-item) {
  border-color: var(--shopping-divider);
}
.shopping-list__items :deep(.shopping-item__line) {
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0;
}
.shopping-list__items :deep(.shopping-item__control) {
  grid-template-columns: 22px minmax(0, 1fr) minmax(0, min(21vw, 84px));
  align-content: center;
  column-gap: var(--space-2);
  row-gap: 2px;
  min-width: 0;
  min-height: 51px;
  padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
}
.shopping-list__items :deep(.shopping-item__control input) {
  grid-column: 1;
  grid-row: 1;
  width: 20px;
  height: 20px;
}
.shopping-list__items :deep(.shopping-item__control strong) {
  grid-column: 2;
  grid-row: 1;
  font-size: 0.94rem;
  line-height: 1.2;
}
.shopping-list__items :deep(.shopping-list__quantity) {
  grid-column: 3;
  grid-row: 1;
  font-size: 0.82rem;
  line-height: 1.2;
}
.shopping-list__items :deep(.shopping-list__sources) {
  grid-column: 2;
  grid-row: 2;
  line-height: 1.05;
}
.shopping-list__items :deep(.shopping-item__control:has(.shopping-list__sources) input),
.shopping-list__items
  :deep(.shopping-item__control:has(.shopping-list__sources) .shopping-list__quantity) {
  grid-row: 1 / span 2;
}
.shopping-list__items :deep(.shopping-item__edit) {
  width: 44px;
  height: 44px;
  border-radius: 4px;
}
.shopping-list__items :deep(.shopping-item__editor) {
  margin: 0 0 var(--space-2);
  padding: var(--space-2);
  border-color: var(--shopping-divider);
  border-radius: 4px;
  background: var(--shopping-section);
}
.shopping-list__items :deep(.shopping-item__fields) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.shopping-list__items :deep(.shopping-item__editor-actions) {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.shopping-list__items :deep(.shopping-item__editor-actions > span) {
  flex: 1;
}
.shopping-list__items :deep(.shopping-item__editor .app-button) {
  min-height: 44px;
  padding-inline: var(--space-3);
  border-radius: 6px;
  box-shadow: none;
}
.shopping-list__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  justify-content: flex-end;
  gap: var(--space-2);
  min-height: 0;
  padding: var(--space-2) 0 2px;
  overflow-y: auto;
  border-top: 1px solid var(--shopping-divider);
  background: var(--color-surface);
}
.shopping-list__actions > :deep(.shopping-quick-add) {
  flex: 1 1 144px;
  min-width: 0;
  border: 0;
}
.shopping-list__actions > :deep(.shopping-quick-add:has(form)) {
  flex-basis: 100%;
}
.shopping-list__actions :deep(.shopping-quick-add__action) {
  min-height: 44px;
  padding: var(--space-1) var(--space-3);
  border-radius: 6px;
  color: var(--color-surface);
  background: var(--color-primary-strong);
  font-size: 0.85rem;
  text-align: center;
}
.shopping-list__actions :deep(.shopping-quick-add form) {
  padding: 0 2px 2px;
}
.shopping-list__actions :deep(.app-button) {
  min-height: 44px;
  padding-inline: var(--space-3);
  border-radius: 6px;
  font-size: 0.85rem;
  box-shadow: none;
}
.shopping-list__close {
  flex-shrink: 0;
  color: var(--color-error);
}
.shopping-list__state {
  display: grid;
  gap: var(--space-2);
  justify-items: center;
  padding: var(--space-6) var(--space-2);
  text-align: center;
}
.shopping-list__state h2 {
  margin: 0;
  font-size: 1rem;
}
.shopping-list__state p {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.85rem;
  line-height: 1.4;
}
.shopping-list__state a {
  display: grid;
  min-height: 44px;
  place-items: center;
  padding: 0 var(--space-2);
  color: var(--color-primary-strong);
  font-size: 0.85rem;
  font-weight: 700;
}
.shopping-list__loading {
  display: grid;
  gap: var(--space-2);
  color: var(--color-text-muted);
  font-size: 0.85rem;
}
.shopping-list__loading span {
  height: 44px;
  border-radius: 4px;
  background: var(--shopping-section);
}
.shopping-list__dialog {
  width: min(calc(100% - 32px), 440px);
  max-height: calc(var(--shopping-detail-viewport, 100dvh) - 2 * var(--space-4));
  overflow-y: auto;
  padding: var(--space-4);
  border: 1px solid var(--shopping-divider);
  border-radius: 8px;
  color: var(--color-text);
  background: var(--color-surface);
}
.shopping-list__dialog::backdrop {
  background: var(--color-overlay);
}
.shopping-list__cost-option {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  font-size: 0.9rem;
}
.shopping-list__dialog h2 {
  margin: 0;
  font-size: 1.15rem;
}
.shopping-list__dialog p {
  margin: var(--space-2) 0;
  font-size: 0.9rem;
  line-height: 1.4;
}
.shopping-list__dialog form > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
@media (max-height: 420px) {
  .shopping-list__identity h1 {
    font-size: 1rem;
  }
}
</style>
