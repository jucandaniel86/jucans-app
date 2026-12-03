<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '@/components/ui/AppButton.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import type { ShoppingListSummary } from '@/types/shopping'
import { actionErrorMessage } from '@/utils/actionError'
import { shoppingListCreatorLabel, shoppingListName } from '@/utils/shoppingPresentation'

defineProps<{ allowDetails?: boolean }>()
const emit = defineEmits<{ selected: [] }>()
const shopping = useActiveShoppingListStore()
const choosing = ref(false)
const error = ref('')
onMounted(() => {
  if (!shopping.error) void shopping.load(false, { includeUnits: false })
})

function listLabel(list: ShoppingListSummary): string {
  return list.name || `${shoppingListName(list)} #${list.id}`
}

async function choose(id?: number): Promise<void> {
  if (choosing.value || shopping.loading || shopping.busy || shopping.error) return
  const hadSelection = Boolean(shopping.list)
  choosing.value = true
  error.value = ''
  try {
    if (id === undefined) await shopping.createOwn()
    else await shopping.selectList(id)
    if (shopping.list && (id !== undefined || !hadSelection)) emit('selected')
  } catch (failure) {
    error.value = actionErrorMessage(failure, 'Nu am putut pregăti lista. Încearcă din nou.')
  } finally {
    choosing.value = false
  }
}
</script>

<template>
  <div class="shopping-picker">
    <p v-if="shopping.loading" role="status">Se încarcă listele…</p>
    <div v-else-if="shopping.error" role="alert">
      <p>{{ shopping.error }}</p>
      <AppButton variant="secondary" @click="shopping.load(true, { includeUnits: false })"
        >Reîncearcă</AppButton
      >
    </div>
    <template v-else>
      <p v-if="!shopping.openLists.length">Nu ai liste deschise.</p>
      <ul v-else>
        <li v-for="list in shopping.openLists" :key="list.id">
          <div>
            <strong>{{ listLabel(list) }}</strong>
            <small>{{ shoppingListCreatorLabel(list) }}</small>
          </div>
          <span v-if="list.id === shopping.selectedId" class="shopping-picker__current"
            >✓ Curentă</span
          >
          <button
            v-else
            type="button"
            :disabled="choosing || shopping.busy"
            :aria-label="`Folosește lista: ${listLabel(list)}`"
            @click="choose(list.id)"
          >
            Folosește
          </button>
          <RouterLink
            v-if="allowDetails && list.id !== shopping.selectedId"
            :to="{ name: 'shopping-list-detail', params: { id: list.id } }"
            :aria-label="`Deschide lista: ${listLabel(list)}`"
            >Deschide</RouterLink
          >
        </li>
      </ul>
      <AppButton
        variant="secondary"
        :loading="shopping.creating"
        :disabled="choosing || shopping.busy"
        @click="choose()"
        >Creează o listă nouă</AppButton
      >
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.shopping-picker {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
}
.shopping-picker p,
.shopping-picker ul {
  margin: 0;
}
.shopping-picker ul {
  padding: 0;
  list-style: none;
}
.shopping-picker li {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  border-bottom: 1px solid var(--color-border);
}
.shopping-picker li div {
  display: grid;
  flex: 1 1 90px;
  min-width: 0;
  padding-block: var(--space-2);
  overflow-wrap: anywhere;
}
.shopping-picker small {
  color: var(--color-text-muted);
}
.shopping-picker li button,
.shopping-picker li a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--color-primary-strong);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}
.shopping-picker__current {
  color: var(--color-primary-strong);
  font-size: 0.8rem;
  font-weight: 700;
}
</style>
