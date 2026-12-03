<script setup lang="ts">
import { computed, nextTick } from 'vue'
import type { ShoppingListTab } from '@/types/shopping'

const props = defineProps<{
  modelValue: ShoppingListTab
  itemsCount: number
  purchasedCount?: number
  recipesCount: number
  panelId: string
}>()
const emit = defineEmits<{ 'update:modelValue': [tab: ShoppingListTab] }>()
const tabs = computed<{ id: ShoppingListTab; label: string; count: number }[]>(() => {
  if (props.purchasedCount === undefined) {
    return [
      { id: 'shopping', label: '🛒 Cumpărături', count: props.itemsCount },
      { id: 'recipes', label: '🍳 Rețete', count: props.recipesCount },
    ]
  }
  return [
    { id: 'shopping', label: 'De cumpărat', count: props.itemsCount - props.purchasedCount },
    { id: 'purchased', label: 'Cumpărate', count: props.purchasedCount },
    { id: 'recipes', label: 'Rețete', count: props.recipesCount },
  ]
})

async function keydown(event: KeyboardEvent): Promise<void> {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const index = tabs.value.findIndex(({ id }) => id === props.modelValue)
  const length = tabs.value.length
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? length - 1
        : (index + (event.key === 'ArrowLeft' ? -1 : 1) + length) % length
  const tab = tabs.value[next]!.id
  emit('update:modelValue', tab)
  await nextTick()
  document.getElementById(`${props.panelId}-${tab}`)?.focus()
}
</script>

<template>
  <div
    class="shopping-tabs"
    :class="{ 'shopping-tabs--products': purchasedCount !== undefined }"
    role="tablist"
    aria-label="Conținutul listei"
    @keydown="keydown"
  >
    <button
      v-for="tab in tabs"
      :id="`${panelId}-${tab.id}`"
      :key="tab.id"
      type="button"
      role="tab"
      :aria-selected="modelValue === tab.id"
      :aria-controls="panelId"
      :tabindex="modelValue === tab.id ? 0 : -1"
      @click="emit('update:modelValue', tab.id)"
    >
      <span>{{ tab.label }}</span> <span>({{ tab.count }})</span>
    </button>
  </div>
</template>

<style scoped>
.shopping-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  flex-shrink: 0;
  border-bottom: 1px solid var(--color-border);
}
.shopping-tabs button {
  display: flex;
  flex-wrap: wrap;
  align-content: center;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  height: 48px;
  min-width: 0;
  padding: var(--space-1) var(--space-2);
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.8rem;
  font-weight: 750;
  line-height: 1.2;
  cursor: pointer;
}
.shopping-tabs button[aria-selected='true'] {
  border-bottom-color: var(--color-primary-strong);
  color: var(--color-primary-strong);
  background: var(--color-primary-soft);
}
.shopping-tabs--products {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.shopping-tabs--products button {
  height: auto;
  min-height: 44px;
  padding: var(--space-1);
}
.shopping-tabs--products button[aria-selected='true'] {
  background: transparent;
}
.shopping-tabs--products button:focus-visible {
  outline-offset: -3px;
}
</style>
