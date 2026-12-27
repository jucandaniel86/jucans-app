<script setup lang="ts">
import { computed } from 'vue'
import type { NoteCategory } from '@/services/notesApi'
import { categoryIcons } from '@/views/finance/categoryIcons'

const props = defineProps<{ category: NoteCategory | null }>()
const path = computed(() => {
  const icon = props.category?.icon
  return icon && Object.hasOwn(categoryIcons, icon) ? categoryIcons[icon] : categoryIcons.book
})
</script>

<template>
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    :style="{ color: category?.color || 'var(--color-primary-strong)' }"
  >
    <path :d="path" />
  </svg>
</template>
