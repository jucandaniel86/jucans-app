<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '@/components/ui/AppButton.vue'
import ProjectCategoryGroups from '@/components/projects/ProjectCategoryGroups.vue'
import { useAuthStore } from '@/stores/auth'
import { useDailyTasksStore } from '@/stores/dailyTasks'
import { useProjectFavoritesStore } from '@/stores/projectFavorites'
import ProjectImportDialog from '@/components/projects/ProjectImportDialog.vue'
import { projectsApi } from '@/services/projectsApi'
import type { Project } from '@/types/projects'
import { projectError } from '@/utils/projectPresentation'

function section() {
  return {
    items: [] as Project[],
    loading: false,
    loaded: false,
    error: '',
    page: 0,
    lastPage: 1,
    revision: 0,
  }
}
const active = reactive(section())
const inactive = reactive(section())
const actions = ref<HTMLDetailsElement | null>(null)
const history = ref<HTMLDetailsElement | null>(null)
const importDialog = ref<InstanceType<typeof ProjectImportDialog> | null>(null)
const importedProjects = reactive(new Map<number, Project>())
const favorites = useProjectFavoritesStore()
const auth = useAuthStore()
const dailyTasks = useDailyTasksStore()
const activeCategories = ref<InstanceType<typeof ProjectCategoryGroups>>()
const inactiveCategories = ref<InstanceType<typeof ProjectCategoryGroups>>()
const search = ref('')
const appliedSearch = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined

function closeActions(restoreFocus = false): void {
  if (!actions.value) return
  actions.value.open = false
  if (restoreFocus) actions.value.querySelector('summary')?.focus()
}

function openImport(): void {
  closeActions(true)
  importDialog.value?.open()
}

async function showImported(project: Project): Promise<void> {
  void dailyTasks.refresh()
  search.value = ''
  if (appliedSearch.value) applySearch('')
  importedProjects.set(project.id, project)
  if (project.status !== 'active' && history.value) history.value.open = true
  const groups = project.status === 'active' ? activeCategories : inactiveCategories
  groups.value?.expand(project)
  await nextTick()
  const card = document.getElementById(`listed-project-${project.id}`)
  card?.scrollIntoView?.({ block: 'nearest' })
  card?.focus({ preventScroll: true })
}

function listedItems(status: 'active' | 'inactive'): Project[] {
  const state = status === 'active' ? active : inactive
  const items = new Map(state.items.map((project) => [project.id, project]))
  for (const project of importedProjects.values()) {
    if (
      (project.status === 'active') === (status === 'active') &&
      project.name.toLocaleLowerCase().includes(appliedSearch.value.toLocaleLowerCase())
    )
      items.set(project.id, project)
    else items.delete(project.id)
  }
  return [...items.values()]
}
const activeItems = computed(() => listedItems('active'))
const inactiveItems = computed(() => listedItems('inactive'))
async function load(status: 'active' | 'inactive', more = false): Promise<void> {
  const state = status === 'active' ? active : inactive
  if (state.loading) return
  const revision = ++state.revision
  const query = appliedSearch.value
  state.loading = true
  state.error = ''
  try {
    const page = more ? state.page + 1 : 1
    const response = await (query
      ? projectsApi.list(status, page, 30, false, query)
      : projectsApi.list(status, page))
    if (state.revision !== revision) return
    const items = more ? [...state.items, ...response.data] : response.data
    state.items = [...new Map(items.map((project) => [project.id, project])).values()]
    state.page = response.meta.current_page
    state.lastPage = response.meta.last_page
    state.loaded = true
  } catch (failure) {
    if (state.revision === revision) state.error = projectError(failure)
  } finally {
    if (state.revision === revision) state.loading = false
  }
}
function toggleHistory(event: Event): void {
  if ((event.target as HTMLDetailsElement).open && !inactive.loaded) void load('inactive')
}
function resetListings(): void {
  for (const state of [active, inactive]) {
    Object.assign(state, section(), { revision: state.revision + 1 })
  }
  if (auth.user) {
    void load('active')
    if (history.value?.open) void load('inactive')
  }
}
function applySearch(query: string): void {
  if (query === appliedSearch.value) return
  appliedSearch.value = query
  resetListings()
}
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => applySearch(value.trim()), 300)
})
onMounted(() => {
  void favorites.load().catch(() => {})
  void load('active')
})
watch([() => auth.sessionRevision, () => auth.user?.id], () => {
  clearTimeout(searchTimer)
  importedProjects.clear()
  search.value = ''
  appliedSearch.value = ''
  if (history.value) history.value.open = false
  resetListings()
})
onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  active.revision++
  inactive.revision++
})
</script>

<template>
  <section class="projects-page projects-list">
    <header class="projects-header">
      <div>
        <h1>Projects</h1>
      </div>
      <details
        ref="actions"
        class="projects-actions"
        @keydown.esc.prevent.stop="closeActions(true)"
      >
        <summary aria-label="Acțiuni proiecte" title="Acțiuni proiecte">⋯</summary>
        <div class="projects-actions__menu">
          <RouterLink :to="{ name: 'project-create' }" @click="closeActions()"
            >Proiect nou</RouterLink
          >
          <button type="button" @click="openImport">Importă din ChatGPT</button>
        </div>
      </details>
    </header>
    <ProjectImportDialog ref="importDialog" @imported="showImported" />
    <label class="projects-list__search">
      <span>Caută proiecte</span>
      <input v-model="search" type="search" maxlength="255" placeholder="Caută după nume" />
    </label>
    <p v-if="active.loading && !active.loaded" role="status">Se încarcă proiectele…</p>
    <div v-if="active.error" class="projects-error" role="alert">
      <p>{{ active.error }}</p>
      <AppButton variant="secondary" @click="load('active', active.loaded)"
        >Încearcă din nou</AppButton
      >
    </div>
    <div v-if="active.loaded && !activeItems.length && !appliedSearch" class="projects-empty">
      <span aria-hidden="true">🌱</span>
      <h2>Cu ce vrei să începi?</h2>
      <p>Adaugă primul proiect și fă loc lucrurilor care contează pentru tine.</p>
      <RouterLink class="projects-link" :to="{ name: 'project-create' }"
        >Creează un proiect</RouterLink
      >
    </div>
    <p v-if="active.loaded && !activeItems.length && appliedSearch" class="projects-muted">
      Niciun proiect activ nu corespunde căutării.
    </p>
    <ProjectCategoryGroups ref="activeCategories" :projects="activeItems" />
    <AppButton
      v-if="active.loaded && active.page < active.lastPage"
      variant="secondary"
      block
      :loading="active.loading"
      @click="load('active', true)"
      >Mai multe proiecte</AppButton
    >
    <details ref="history" class="projects-history" @toggle="toggleHistory">
      <summary>Finalizate și arhivate</summary>
      <p v-if="inactive.loading && !inactive.loaded" role="status">Se încarcă istoricul…</p>
      <div v-if="inactive.error" class="projects-error" role="alert">
        <p>{{ inactive.error }}</p>
        <AppButton variant="secondary" @click="load('inactive', inactive.loaded)"
          >Încearcă din nou</AppButton
        >
      </div>
      <p v-if="inactive.loaded && !inactiveItems.length" class="projects-muted">
        Nu ai proiecte finalizate sau arhivate.
      </p>
      <ProjectCategoryGroups ref="inactiveCategories" :projects="inactiveItems" />
      <AppButton
        v-if="inactive.loaded && inactive.page < inactive.lastPage"
        variant="secondary"
        block
        :loading="inactive.loading"
        @click="load('inactive', true)"
        >Mai multe din istoric</AppButton
      >
    </details>
  </section>
</template>

<style src="./projects.css"></style>

<style scoped>
.projects-page.projects-list {
  gap: var(--space-2);
}
.projects-list__search {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
  color: var(--color-text-muted);
  font-size: 0.8rem;
  font-weight: 650;
}
.projects-list__search input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding-inline: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-text);
  background: var(--color-surface);
}
.projects-list .projects-history {
  margin-top: var(--space-2);
}
.projects-list .projects-history[open] > :not(summary) {
  margin-top: var(--space-2);
}
</style>
