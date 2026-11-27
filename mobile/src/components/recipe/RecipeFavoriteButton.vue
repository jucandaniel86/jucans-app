<script setup lang="ts">
import { computed } from 'vue'

import HeartIcon from '@/components/icons/HeartIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { useRecipeFavoritesStore } from '@/stores/recipeFavorites'
import type { RecipeSummary } from '@/types/food'

const props = defineProps<{ recipe: Pick<RecipeSummary, 'id' | 'name' | 'is_favorite'> }>()
const auth = useAuthStore()
const favorites = useRecipeFavoritesStore()
const change = computed(() => favorites.changes.get(props.recipe.id))
const isFavorite = computed(() => change.value?.isFavorite ?? props.recipe.is_favorite ?? false)
</script>

<template>
  <button
    v-if="auth.user"
    class="recipe-favorite"
    type="button"
    :aria-label="`Favorită: ${recipe.name}`"
    :aria-pressed="isFavorite"
    :title="isFavorite ? 'Elimină din favorite' : 'Adaugă la favorite'"
    :disabled="change?.pending"
    @click.stop="favorites.toggle(recipe.id, recipe.is_favorite ?? false)"
    @keydown.stop
  >
    <HeartIcon />
  </button>
</template>

<style scoped>
.recipe-favorite {
  display: inline-grid;
  flex: none;
  width: 44px;
  min-height: 44px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-text-muted);
  background: var(--color-surface);
  cursor: pointer;
}

.recipe-favorite:disabled {
  cursor: default;
}

.recipe-favorite svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}

.recipe-favorite[aria-pressed='true'] svg {
  color: var(--color-pink);
  fill: currentColor;
}
</style>
