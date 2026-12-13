<script setup lang="ts">
defineProps<{
  fill: number | null
  tone: 'muted' | 'accent' | 'credit' | 'negative' | 'outlined'
}>()
</script>

<template>
  <span class="finance-chart-track" aria-hidden="true">
    <span
      v-if="fill !== null"
      class="finance-chart-track__bar"
      :data-tone="tone"
      :style="{ width: `${fill}%` }"
    />
  </span>
</template>

<style scoped>
.finance-chart-track {
  display: block;
  height: 8px;
  border-radius: 2px;
  background: var(--finance-separator);
}

.finance-chart-track__bar {
  display: block;
  min-width: 2px;
  height: 100%;
  border-radius: inherit;
  background: var(--finance-muted);
}

.finance-chart-track__bar[data-tone='accent'] {
  background: var(--finance-accent);
}

.finance-chart-track__bar[data-tone='credit'] {
  background: var(--finance-credit);
}

.finance-chart-track__bar[data-tone='negative'] {
  background: var(--finance-negative);
}

.finance-chart-track__bar[data-tone='outlined'] {
  background: transparent;
  border: 1px solid var(--finance-credit);
}
</style>
