<script setup lang="ts">
import { computed, reactive } from 'vue'
import ProjectCard from './ProjectCard.vue'
import { useProjectFavoritesStore } from '@/stores/projectFavorites'
import type { Project } from '@/types/projects'

const props = defineProps<{ projects: Project[] }>()
const favorites = useProjectFavoritesStore()
const collapsed = reactive(new Set<number>())
const categoryId = (project: Project) => project.category?.id ?? 0

const groups = computed(() => {
  const categories = new Map<
    number,
    { id: number; name: string; order: number; projects: Project[] }
  >()
  for (const project of props.projects) {
    const id = categoryId(project)
    let group = categories.get(id)
    if (!group) {
      group = {
        id,
        name: project.category?.name ?? 'Fără categorie',
        order: project.category?.sort_order ?? Infinity,
        projects: [],
      }
      categories.set(id, group)
    }
    group.projects.push(project)
  }
  return [...categories.values()]
    .sort((a, b) => a.order - b.order || a.id - b.id)
    .map((group) => ({
      ...group,
      projects: group.projects.sort(
        (a, b) => b.last_activity_at.localeCompare(a.last_activity_at) || b.id - a.id,
      ),
    }))
})
function toggle(id: number, event: Event): void {
  if ((event.currentTarget as HTMLDetailsElement).open) collapsed.delete(id)
  else collapsed.add(id)
}
function expand(project: Project): void {
  collapsed.delete(categoryId(project))
}
defineExpose({ expand })
</script>

<template>
  <details
    v-for="group in groups"
    :key="group.id"
    class="projects-category"
    :open="!collapsed.has(group.id)"
    @toggle="toggle(group.id, $event)"
  >
    <summary>
      <h2>
        {{ group.name }} <span class="projects-category__count">{{ group.projects.length }}</span
        ><span class="projects-category__chevron" aria-hidden="true">›</span>
      </h2>
    </summary>
    <ProjectCard
      v-for="project in group.projects"
      :key="project.id"
      :project="project"
      :favorite="favorites.isFavorite(project)"
      :pending="favorites.isPending(project.id)"
      @favorite="favorites.toggle(project)"
    />
  </details>
</template>

<style scoped>
.projects-category {
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}
.projects-category summary {
  display: grid;
  min-height: 44px;
  align-items: center;
  padding: var(--space-1) var(--space-3);
  border-radius: 7px;
  background: var(--color-surface-soft);
  cursor: pointer;
  list-style: none;
}
.projects-category summary::-webkit-details-marker {
  display: none;
}
.projects-category[open] summary {
  border-bottom: 1px solid var(--color-border);
  border-end-start-radius: 0;
  border-end-end-radius: 0;
}
.projects-category summary:focus-visible {
  outline-offset: -3px;
}
.projects-category summary h2 {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.projects-category__count,
.projects-category__chevron {
  color: var(--color-text-muted);
}
.projects-category__count {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.projects-category__chevron {
  margin-inline-start: auto;
  font-size: 1.2rem;
}
.projects-category[open] .projects-category__chevron {
  transform: rotate(90deg);
}
</style>
