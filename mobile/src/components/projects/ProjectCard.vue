<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { Project } from '@/types/projects'
import { projectIcon, projectStatuses } from '@/utils/projectPresentation'

defineProps<{ project: Project; favorite: boolean; pending?: boolean }>()
defineEmits<{ favorite: [] }>()
</script>

<template>
  <div class="project-card">
    <RouterLink
      :id="`listed-project-${project.id}`"
      class="project-card__link"
      :to="{ name: 'project-detail', params: { id: project.id } }"
    >
      <span class="project-card__icon" aria-hidden="true">{{ projectIcon(project.icon) }}</span>
      <span class="project-card__body">
        <strong>{{ project.name }}</strong>
        <small v-if="project.status !== 'active'">{{ projectStatuses[project.status] }}</small>
      </span>
      <span class="project-card__arrow" aria-hidden="true">›</span>
    </RouterLink>
    <button
      type="button"
      class="project-card__favorite"
      :aria-label="`Favorit: ${project.name}`"
      :aria-pressed="favorite"
      :aria-busy="pending"
      :disabled="pending"
      @click="$emit('favorite')"
    >
      <span aria-hidden="true">{{ favorite ? '★' : '☆' }}</span>
    </button>
  </div>
</template>

<style scoped>
.project-card {
  position: relative;
  min-width: 0;
}
.project-card + .project-card {
  border-top: 1px solid var(--color-border);
}
.project-card__link {
  display: flex;
  min-width: 0;
  min-height: 48px;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) 72px var(--space-1) var(--space-3);
  text-decoration: none;
}
.project-card__link:active {
  background: var(--color-surface-soft);
}
.project-card__icon {
  display: grid;
  flex: 0 0 28px;
  height: 28px;
  place-items: center;
  border-radius: 6px;
  background: var(--color-primary-soft);
  font-size: 1rem;
}
.project-card__body {
  display: grid;
  min-width: 0;
  line-height: 1.25;
}
.project-card__body strong {
  overflow: hidden;
  font-size: 0.9rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-card__body small {
  color: var(--color-text-muted);
  font-size: 0.7rem;
}
.project-card__arrow,
.project-card__favorite {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
}
.project-card__arrow {
  right: var(--space-3);
  color: var(--color-text-muted);
  font-size: 1.15rem;
}
.project-card__favorite {
  right: 22px;
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  color: var(--color-text-muted);
  background: transparent;
  font-size: 1.35rem;
  cursor: pointer;
}
.project-card__favorite[aria-pressed='true'] {
  color: var(--color-primary-strong);
}
.project-card__favorite:disabled {
  opacity: 0.65;
  cursor: wait;
}
.project-card__link:focus-visible,
.project-card__favorite:focus-visible {
  outline-offset: -3px;
}
@media (hover: hover) and (pointer: fine) {
  .project-card__link:hover,
  .project-card__favorite:hover {
    background: var(--color-surface-soft);
  }
}
</style>
