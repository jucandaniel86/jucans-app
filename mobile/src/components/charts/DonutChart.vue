<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  segments: { id: string | number; value: number; color: string; label: string }[]
  interactive?: boolean
}>()
const emit = defineEmits<{ select: [id: string | number] }>()

const arcs = computed(() => {
  const segments = props.segments.filter(({ value }) => Number.isFinite(value) && value > 0)
  const largest = segments.reduce((max, { value }) => Math.max(max, value), 0)
  const total = segments.reduce((sum, { value }) => sum + value / largest, 0)
  let offset = 0
  return segments.map((segment) => {
    const length = (segment.value / largest / total) * 100
    const arc = { ...segment, length, offset }
    offset += length
    return arc
  })
})
</script>

<template>
  <svg
    v-if="arcs.length"
    viewBox="0 0 180 180"
    role="img"
    :aria-label="arcs.map(({ label }) => label).join('; ')"
  >
    <circle
      v-for="arc in arcs"
      :key="arc.id"
      cx="90"
      cy="90"
      r="62"
      pathLength="100"
      fill="none"
      :stroke="arc.color"
      stroke-width="27"
      :stroke-dasharray="`${arc.length} ${100 - arc.length}`"
      :stroke-dashoffset="-arc.offset"
      transform="rotate(-90 90 90)"
      :class="{ 'donut-chart__selectable': interactive }"
      @click="interactive && emit('select', arc.id)"
    >
      <title>{{ arc.label }}</title>
    </circle>
  </svg>
</template>

<style scoped>
.donut-chart__selectable {
  cursor: pointer;
}
</style>
