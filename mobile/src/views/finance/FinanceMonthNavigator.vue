<script setup lang="ts">
defineProps<{ month: Date }>()
const emit = defineEmits<{ change: [offset: number] }>()

const monthFormat = new Intl.DateTimeFormat('ro-RO', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
</script>

<template>
  <div class="finance__month" role="group" aria-label="Luna selectată">
    <button type="button" aria-label="Luna anterioară" @click="emit('change', -1)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
    </button>
    <span aria-live="polite">{{ monthFormat.format(month) }}</span>
    <button type="button" aria-label="Luna următoare" @click="emit('change', 1)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
    </button>
  </div>
</template>

<style scoped>
.finance__month {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 500;
}

.finance__month span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.finance__month button {
  display: grid;
  width: 36px;
  min-height: 44px;
  flex: 0 0 36px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--finance-radius);
  background: transparent;
  cursor: pointer;
}

.finance__month button:hover {
  color: var(--finance-accent);
}

.finance__month svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
