<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  onBeforeRouteLeave,
  RouterLink,
  useRoute,
  useRouter,
  type LocationQueryRaw,
} from 'vue-router'

import RecipeCard from '@/components/recipe/RecipeCard.vue'
import AppButton from '@/components/ui/AppButton.vue'
import { foodApi } from '@/services/foodApi'
import { useAuthStore } from '@/stores/auth'
import { useRecipeFavoritesStore } from '@/stores/recipeFavorites'
import type { PaginationMeta, RecipeFilterConfig, RecipeSort, RecipeSummary } from '@/types/food'

type QueryUpdateSource = 'search' | 'filters' | 'pagination' | 'sort'
type FilterGroup = 'tags' | 'structure' | 'author'

const sortOptions: { value: RecipeSort; label: string }[] = [
  { value: 'favorites_first', label: 'Favoritele primele' },
  { value: 'orders_desc', label: 'Cele mai comandate' },
  { value: 'orders_asc', label: 'Cele mai puțin comandate' },
  { value: 'views_desc', label: 'Cele mai vizualizate' },
  { value: 'views_asc', label: 'Cele mai puțin vizualizate' },
  { value: 'name_asc', label: 'Nume A–Z' },
  { value: 'name_desc', label: 'Nume Z–A' },
  { value: 'recent', label: 'Adăugate recent' },
]
const defaultSort: RecipeSort = 'orders_desc'

const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()
const listingName = route.name
const favoritesOnly = listingName === 'recipe-favorites'
const favorites = useRecipeFavoritesStore()
const availableSortOptions = favoritesOnly
  ? sortOptions.filter((option) => option.value !== 'favorites_first')
  : sortOptions
const filterConfig = ref<RecipeFilterConfig>()
const filterConfigError = ref(false)
const recipes = ref<RecipeSummary[]>([])
const pagination = ref<PaginationMeta | null>(null)
const routeSearch = computed(() => (typeof route.query.q === 'string' ? route.query.q : ''))
const search = ref(routeSearch.value)
const searchTerm = computed(() => search.value.trim())
const routeSearchTerm = computed(() => routeSearch.value.trim())
const sortDialog = ref<HTMLDialogElement | null>(null)
const filterDialog = ref<HTMLDialogElement | null>(null)
const filterTitle = ref<HTMLHeadingElement | null>(null)
const filterGroup = ref<FilterGroup>()
const draftFilters = ref<{ tags: number[]; structure?: number; author?: number }>({ tags: [] })
const selectedSort = computed(() => {
  const sort = route.query.sort
  if (sort === 'name') return 'name_asc'
  if (sort === 'newest') return 'recent'
  return availableSortOptions.find((option) => option.value === sort)?.value ?? defaultSort
})
const displayedSearch = ref('')
const initialLoading = ref(true)
const loading = ref(true)
const loadingMore = ref(false)
const needsFavoriteRefresh = ref(false)
const error = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | undefined
let requestSequence = 0
let filterConfigSequence = 0
let syncingRoute = false
let interruptedLoad = false
let pendingQueryUpdate: { path: string; source: QueryUpdateSource } | undefined
let disposed = false
let restoring = true
let loadedFilters = ''
let scrollFrame = 0
let filtersReady: Promise<unknown> = Promise.resolve()

const requestedPage = computed(() => {
  const page = Number(route.query.page)
  return Number.isSafeInteger(page) && page > 0 ? page : 1
})
const filterKey = computed(() =>
  JSON.stringify({
    ...route.query,
    q: routeSearchTerm.value || undefined,
    sort: selectedSort.value === defaultSort ? undefined : selectedSort.value,
    page: undefined,
  }),
)

function saveListPosition(): void {
  if (
    disposed ||
    restoring ||
    route.name !== listingName ||
    window.history.state?.current !== route.fullPath
  )
    return
  window.history.replaceState(
    {
      ...window.history.state,
      recipeList: { path: route.fullPath, top: window.scrollY },
    },
    '',
  )
}
function trackScroll(): void {
  cancelAnimationFrame(scrollFrame)
  scrollFrame = requestAnimationFrame(saveListPosition)
}
async function restoreListPosition(top: number, sequence: number): Promise<void> {
  const path = route.fullPath
  await filtersReady
  await nextTick()
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  if (disposed || sequence !== requestSequence || route.fullPath !== path) return
  if (searchTerm.value === routeSearchTerm.value) {
    window.scrollTo({ top, left: 0, behavior: 'instant' })
  }
  restoring = false
  saveListPosition()
}
const selectedTags = computed(() => [
  ...new Set(
    (typeof route.query.tags === 'string' ? route.query.tags : '')
      .split(',')
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0),
  ),
])
const selectedStructure = computed(() => {
  const id = Number(route.query.daily_structure)
  return Number.isInteger(id) && id > 0 ? id : undefined
})
const selectedAuthor = computed(() => {
  const id = Number(route.query.author_id)
  return Number.isInteger(id) && id > 0 ? id : undefined
})
const activeFilterCount = computed(
  () =>
    selectedTags.value.length +
    Number(selectedStructure.value !== undefined) +
    Number(selectedAuthor.value !== undefined),
)
const filterGroups = computed(() => {
  const { tags: tagIds, structure, author } = draftFilters.value
  const structures = filterConfig.value?.daily_structures ?? []
  const authors = filterConfig.value?.authors ?? []
  return {
    tags: {
      label: 'Tags',
      summary: tagIds.length ? String(tagIds.length) : 'Toate',
      allLabel: 'Toate tagurile',
      options: filterConfig.value?.tags ?? [],
    },
    structure: {
      label: 'Tip masă',
      summary:
        structure === undefined
          ? 'Toate'
          : (structures.find((item) => item.id === structure)?.name ?? `#${structure}`),
      allLabel: 'Toate mesele',
      options: structures,
    },
    author: {
      label: 'Autor',
      summary:
        author === undefined
          ? 'Toți'
          : (authors.find((item) => item.id === author)?.name ??
            recipes.value.find((recipe) => recipe.author?.id === author)?.author?.name ??
            `#${author}`),
      allLabel: 'Toți autorii',
      options: authors,
    },
  }
})
const activeFilterGroup = computed(() => filterGroup.value && filterGroups.value[filterGroup.value])
const hasFilters = computed(() => Boolean(displayedSearch.value || activeFilterCount.value))
const total = computed(() => pagination.value?.total ?? 0)
const canLoadMore = computed(() =>
  favoritesOnly
    ? recipes.value.length < total.value
    : Boolean(pagination.value && pagination.value.current_page < pagination.value.last_page),
)
const resultLabel = computed(() => {
  const noun = total.value === 1 ? 'rețetă' : 'rețete'
  return displayedSearch.value
    ? `${total.value} ${noun} pentru „${displayedSearch.value}”`
    : `${total.value} ${noun}`
})

async function loadRecipes(
  page = requestedPage.value,
  mode: 'restore' | 'search' | 'append' = 'restore',
): Promise<boolean> {
  const sequence = ++requestSequence
  const append = mode === 'append'
  const path = route.fullPath
  const key = filterKey.value
  const query = routeSearchTerm.value
  const filters = {
    search: query || undefined,
    tags: selectedTags.value,
    dailyStructure: selectedStructure.value,
    authorId: selectedAuthor.value,
    sort: selectedSort.value,
    favoritesOnly,
  }
  const favoriteMutation = favorites.lastMutation
  const usesFavorites = favoritesOnly || filters.sort === 'favorites_first'
  const isCurrent = () =>
    sequence === requestSequence &&
    path === route.fullPath &&
    query === searchTerm.value &&
    (!usesFavorites || favoriteMutation === favorites.lastMutation)

  interruptedLoad = false
  loadingMore.value = append
  loading.value = !append
  error.value = ''
  const saved = window.history.state?.recipeList
  const listState = mode === 'restore' && saved?.path === route.fullPath ? saved : null
  const top = Number(listState?.top ?? 0)
  restoring = mode === 'restore'

  try {
    // Stage all requested pages so a stale or failed refresh cannot replace the displayed list.
    // A removal can leave the last loaded page partly filled. Replace that suffix on append.
    const prefixLength = (page - 1) * (pagination.value?.per_page ?? 0)
    const nextRecipes = append ? recipes.value.slice(0, prefixLength) : []
    let nextPagination = pagination.value
    for (let current = append ? page : 1; current <= page; current++) {
      const response = await foodApi.listRecipes({ ...filters, page: current })
      if (!isCurrent()) return false

      nextRecipes.push(...response.data)
      nextPagination = response.meta
      if (current >= response.meta.last_page) break
    }
    recipes.value = nextRecipes
    pagination.value = nextPagination
    displayedSearch.value = query
    loadedFilters = key
    needsFavoriteRefresh.value = false
    return true
  } catch {
    if (isCurrent()) error.value = 'Nu am putut încărca rețetele.'
    return false
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      loadingMore.value = false
      const current = isCurrent()
      if (current) initialLoading.value = false
      else interruptedLoad = true
      if (restoring && current) await restoreListPosition(top, sequence)
      else {
        restoring = false
        saveListPosition()
      }
    }
  }
}

async function loadMore(): Promise<void> {
  if (
    loading.value ||
    loadingMore.value ||
    needsFavoriteRefresh.value ||
    !canLoadMore.value ||
    loadedFilters !== filterKey.value ||
    searchTerm.value !== routeSearchTerm.value
  )
    return
  const path = route.fullPath
  const meta = pagination.value
  if (!meta) return
  const page = favoritesOnly
    ? Math.floor(recipes.value.length / meta.per_page) + 1
    : meta.current_page + 1
  const loaded = await loadRecipes(page, 'append')
  if (
    !loaded ||
    disposed ||
    route.name !== listingName ||
    route.fullPath !== path ||
    searchTerm.value !== routeSearchTerm.value ||
    pagination.value?.current_page !== page
  )
    return
  await replaceListQuery({ ...route.query, page: String(page) }, 'pagination')
  saveListPosition()
}

async function replaceListQuery(query: LocationQueryRaw, source: QueryUpdateSource): Promise<void> {
  const location = { query }
  const update = { path: router.resolve(location).fullPath, source }
  pendingQueryUpdate = update
  try {
    await router.replace(location)
  } finally {
    if (pendingQueryUpdate === update) pendingQueryUpdate = undefined
  }
}

function selectSort(sort: RecipeSort): void {
  sortDialog.value?.close()
  if (sort === selectedSort.value) return

  window.clearTimeout(debounceTimer)
  debounceTimer = undefined
  void replaceListQuery(
    {
      ...route.query,
      q: searchTerm.value || undefined,
      sort: sort === defaultSort ? undefined : sort,
      page: undefined,
    },
    'sort',
  )
}

async function openFilters(): Promise<void> {
  draftFilters.value = {
    tags: [...selectedTags.value],
    structure: selectedStructure.value,
    author: selectedAuthor.value,
  }
  filterGroup.value = undefined
  await nextTick()
  filterDialog.value?.showModal()
}

async function showFilterGroup(group?: FilterGroup): Promise<void> {
  filterGroup.value = group
  await nextTick()
  filterTitle.value?.focus({ preventScroll: true })
}

function isDraftSelected(id?: number): boolean {
  const group = filterGroup.value
  if (!group) return false
  if (group !== 'tags') return draftFilters.value[group] === id
  return id === undefined
    ? draftFilters.value.tags.length === 0
    : draftFilters.value.tags.includes(id)
}

function toggleDraftOption(id?: number): void {
  const group = filterGroup.value
  if (!group) return
  const draft = draftFilters.value
  if (group !== 'tags') {
    draft[group] = draft[group] === id ? undefined : id
  } else if (id === undefined) {
    draft.tags = []
  } else {
    draft.tags = draft.tags.includes(id)
      ? draft.tags.filter((tag) => tag !== id)
      : [...draft.tags, id]
  }
}

function applyFilters(): void {
  filterDialog.value?.close()
  const { tags: ids, structure, author } = draftFilters.value
  if (
    ids.length === selectedTags.value.length &&
    ids.every((id) => selectedTags.value.includes(id)) &&
    structure === selectedStructure.value &&
    author === selectedAuthor.value
  )
    return

  window.clearTimeout(debounceTimer)
  debounceTimer = undefined
  void replaceListQuery(
    {
      ...route.query,
      q: searchTerm.value || undefined,
      tags: ids.length ? ids.join(',') : undefined,
      daily_structure: structure ? String(structure) : undefined,
      author_id: author ? String(author) : undefined,
      page: undefined,
    },
    'filters',
  )
}

function applySearch(): void {
  debounceTimer = undefined
  const query = searchTerm.value
  if (query === routeSearchTerm.value) {
    // A draft that reverted can leave a navigation load unfinished.
    if (
      needsFavoriteRefresh.value ||
      (interruptedLoad &&
        (loadedFilters !== filterKey.value ||
          pagination.value?.current_page !== requestedPage.value))
    )
      void loadRecipes(requestedPage.value, 'search')
    return
  }
  void replaceListQuery({ ...route.query, q: query || undefined, page: undefined }, 'search')
}

watch(
  search,
  () => {
    if (syncingRoute) return
    window.clearTimeout(debounceTimer)
    debounceTimer = window.setTimeout(applySearch, 350)
  },
  { flush: 'sync' },
)

watch(
  () => route.fullPath,
  (path) => {
    if (route.name !== listingName) return
    const source = pendingQueryUpdate?.path === path ? pendingQueryUpdate.source : undefined
    if (source === 'pagination') return
    if (source && searchTerm.value !== routeSearchTerm.value) {
      if (debounceTimer === undefined) applySearch()
      return
    }
    window.clearTimeout(debounceTimer)
    debounceTimer = undefined
    if (!source) {
      syncingRoute = true
      search.value = routeSearch.value
      syncingRoute = false
    }
    if (
      source !== 'sort' &&
      source !== 'filters' &&
      !needsFavoriteRefresh.value &&
      loadedFilters === filterKey.value &&
      pagination.value?.current_page === requestedPage.value
    ) {
      requestSequence++
      interruptedLoad = false
      loading.value = false
      loadingMore.value = false
      restoring = false
      error.value = ''
      const saved = window.history.state?.recipeList
      if (!source && saved?.path === path) {
        restoring = true
        void restoreListPosition(Number(saved.top ?? 0), requestSequence)
      } else {
        saveListPosition()
      }
      return
    }
    void loadRecipes(requestedPage.value, source ? 'search' : 'restore')
  },
)

async function loadFilterConfig(): Promise<void> {
  const sequence = ++filterConfigSequence
  filterConfigError.value = false
  try {
    const { recipe_filters } = await foodApi.getConfig({ recipeFilters: true, favoritesOnly })
    if (disposed || sequence !== filterConfigSequence) return
    filterConfig.value = recipe_filters
    filterConfigError.value = recipe_filters === undefined
  } catch {
    if (!disposed && sequence === filterConfigSequence) filterConfigError.value = true
  }
}

function removeFavoriteFromResults(recipeId: number): boolean {
  const meta = pagination.value
  if (!meta) return false

  const remaining = recipes.value.filter((recipe) => recipe.id !== recipeId)
  if (remaining.length === recipes.value.length) return false

  const total = Math.max(0, meta.total - 1)
  const lastPage = Math.max(1, Math.ceil(total / meta.per_page))
  recipes.value = remaining
  pagination.value = {
    ...meta,
    total,
    last_page: lastPage,
    current_page: Math.min(meta.current_page, lastPage),
    from: remaining.length ? 1 : null,
    to: remaining.length || null,
  }
  return true
}

watch(
  () => favorites.lastMutation,
  (mutation) => {
    if (!mutation || !requestSequence || disposed || route.name !== listingName) return
    if (!favoritesOnly && selectedSort.value !== 'favorites_first') return

    if (favoritesOnly) void loadFilterConfig()

    if (favoritesOnly && !mutation.isFavorite) {
      const removed = removeFavoriteFromResults(mutation.recipeId)
      if (
        pagination.value &&
        loadedFilters === filterKey.value &&
        !needsFavoriteRefresh.value &&
        !loading.value
      ) {
        if (removed) {
          const lastPage = pagination.value.last_page
          if (loadingMore.value) {
            requestSequence++
            loadingMore.value = false
            void loadMore()
          } else if (requestedPage.value > lastPage) {
            void replaceListQuery(
              { ...route.query, page: lastPage > 1 ? String(lastPage) : undefined },
              'pagination',
            )
          }
          return
        }
        if (!loadingMore.value && !canLoadMore.value) return
      }
    }

    // Rebuild the loaded prefix when a favorite changes its position across page boundaries.
    needsFavoriteRefresh.value = true
    if (searchTerm.value === routeSearchTerm.value) void loadRecipes(requestedPage.value, 'search')
  },
  { flush: 'sync' },
)

onMounted(() => {
  window.addEventListener('scroll', trackScroll, { passive: true })
  filtersReady = loadFilterConfig()
  void loadRecipes()
})
onBeforeRouteLeave(() => {
  saveListPosition()
  window.clearTimeout(debounceTimer)
})
onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(scrollFrame)
  window.removeEventListener('scroll', trackScroll)
  window.clearTimeout(debounceTimer)
  requestSequence++
})
</script>

<template>
  <section class="recipes-page">
    <header class="recipes-page__header">
      <div>
        <p>Food</p>
        <h1>{{ favoritesOnly ? 'Rețete favorite' : 'Rețetele noastre' }}</h1>
      </div>
      <RouterLink
        v-if="!favoritesOnly && authStore.user?.is_admin"
        class="recipes-page__add"
        :to="{ name: 'recipe-create' }"
        aria-label="Adaugă rețetă"
      >
        <span aria-hidden="true">+</span>
      </RouterLink>
    </header>

    <label class="recipes-page__search">
      <span aria-hidden="true">⌕</span>
      <span class="visually-hidden">Caută rețete</span>
      <input
        v-model="search"
        type="search"
        autocomplete="off"
        placeholder="Caută o rețetă sau un ingredient..."
      />
    </label>

    <div class="recipes-page__toolbar">
      <button
        type="button"
        class="recipes-page__toolbar-button"
        aria-haspopup="dialog"
        aria-controls="recipe-sort-dialog"
        @click="sortDialog?.showModal()"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 5v14m-4-4 4 4 4-4m4 4V5m-4 4 4-4 4 4" />
        </svg>
        Sortare
        <svg class="recipes-page__sort-chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <button
        type="button"
        class="recipes-page__toolbar-button"
        aria-haspopup="dialog"
        aria-controls="recipe-filter-dialog"
        :aria-label="activeFilterCount ? `Filtre, ${activeFilterCount} active` : undefined"
        @click="openFilters"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16l-6 7v5l-4 2v-7L4 5Z" />
        </svg>
        Filtre
        <span v-if="activeFilterCount" class="recipes-page__count-badge" aria-hidden="true">
          {{ activeFilterCount }}
        </span>
      </button>
      <p v-if="pagination" class="recipes-page__count" aria-live="polite">
        <span class="recipes-page__count-badge">{{ total }}</span>
        {{ resultLabel.slice(String(total).length + 1) }}
      </p>
    </div>

    <div v-if="initialLoading" class="recipes-page__skeletons" aria-label="Se încarcă rețetele">
      <div v-for="index in 3" :key="index" class="recipe-skeleton">
        <span />
        <div><span /><span /><span /></div>
      </div>
    </div>

    <div v-else-if="error && recipes.length === 0" class="recipes-state" role="alert">
      <h2>Rețetele au rămas în bucătărie.</h2>
      <p>{{ error }}</p>
      <AppButton
        variant="secondary"
        :disabled="loading || searchTerm !== routeSearchTerm"
        @click="loadRecipes(requestedPage, 'search')"
      >
        Încearcă din nou
      </AppButton>
    </div>

    <div
      v-else-if="
        favoritesOnly &&
        recipes.length === 0 &&
        !canLoadMore &&
        (!hasFilters || filterConfig?.recipes_count === 0)
      "
      class="recipes-state"
    >
      <h2>Încă nu ai rețete favorite</h2>
      <RouterLink class="recipes-state__add" :to="{ name: 'recipes' }">Vezi rețetele</RouterLink>
    </div>

    <div v-else-if="recipes.length === 0 && !canLoadMore && hasFilters" class="recipes-state">
      <h2>Nicio rețetă nu corespunde filtrelor.</h2>
      <button
        v-if="activeFilterCount"
        type="button"
        class="recipes-page__reset"
        @click="openFilters"
      >
        Modifică filtrele
      </button>
    </div>

    <div v-else-if="recipes.length === 0 && !canLoadMore" class="recipes-state">
      <h2>Încă nu avem rețete <span aria-hidden="true">🍳</span></h2>
      <p v-if="!favoritesOnly && authStore.user?.is_admin">Adaugă prima rețetă a familiei.</p>
      <RouterLink
        v-if="!favoritesOnly && authStore.user?.is_admin"
        class="recipes-state__add"
        :to="{ name: 'recipe-create' }"
      >
        + Adaugă rețetă
      </RouterLink>
    </div>

    <template v-else>
      <div class="recipes-page__list">
        <RecipeCard v-for="recipe in recipes" :key="recipe.id" :recipe="recipe" compact />
      </div>

      <p v-if="error" class="recipes-page__more-error" role="alert">{{ error }}</p>
      <button
        v-if="error && (loadedFilters !== filterKey || needsFavoriteRefresh)"
        type="button"
        class="recipes-page__reset"
        :disabled="loading || searchTerm !== routeSearchTerm"
        @click="loadRecipes(requestedPage, 'search')"
      >
        Încearcă din nou
      </button>
      <AppButton
        v-if="canLoadMore"
        block
        variant="secondary"
        :loading="loadingMore"
        :disabled="
          loading ||
          needsFavoriteRefresh ||
          loadedFilters !== filterKey ||
          searchTerm !== routeSearchTerm
        "
        @click="loadMore"
      >
        Încarcă mai multe
      </AppButton>
    </template>

    <dialog
      id="recipe-sort-dialog"
      ref="sortDialog"
      class="recipe-sheet"
      aria-labelledby="recipe-sort-title"
      @click.self="sortDialog?.close()"
    >
      <header class="recipe-sheet__header">
        <h2 id="recipe-sort-title">Sortare</h2>
        <button type="button" aria-label="Închide" @click="sortDialog?.close()">×</button>
      </header>
      <div class="recipe-sheet__options" role="radiogroup" aria-labelledby="recipe-sort-title">
        <label
          v-for="option in availableSortOptions"
          :key="option.value"
          class="recipe-sheet__option"
          :class="{ 'recipe-sheet__option--selected': option.value === selectedSort }"
        >
          <span>{{ option.label }}</span>
          <input
            type="radio"
            name="recipe-sort"
            :value="option.value"
            :checked="option.value === selectedSort"
            :autofocus="option.value === selectedSort"
            @click="option.value === selectedSort && sortDialog?.close()"
            @change="selectSort(option.value)"
          />
        </label>
      </div>
    </dialog>

    <dialog
      id="recipe-filter-dialog"
      ref="filterDialog"
      class="recipe-sheet recipe-sheet--filters"
      aria-labelledby="recipe-filter-title"
      @click.self="filterDialog?.close()"
    >
      <header class="recipe-sheet__header recipe-filter-sheet__header">
        <button
          v-if="activeFilterGroup"
          type="button"
          aria-label="Înapoi la filtre"
          @click="showFilterGroup()"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
        </button>
        <button v-else type="button" aria-label="Închide" @click="filterDialog?.close()">×</button>
        <h2 id="recipe-filter-title" ref="filterTitle" tabindex="-1">
          {{ activeFilterGroup?.label ?? 'Filtre' }}
        </h2>
        <button
          type="button"
          class="recipe-filter-sheet__reset"
          @click="draftFilters = { tags: [] }"
        >
          Resetează
        </button>
      </header>

      <div :key="filterGroup ?? 'groups'" class="recipe-sheet__options">
        <template v-if="activeFilterGroup">
          <button
            v-for="option in [
              {
                id: undefined,
                name: activeFilterGroup.allLabel,
                recipes_count: filterConfig?.recipes_count,
              },
              ...activeFilterGroup.options,
            ]"
            :key="option.id ?? 'all'"
            type="button"
            class="recipe-sheet__option recipe-filter-sheet__row"
            :aria-pressed="isDraftSelected(option.id)"
            @click="toggleDraftOption(option.id)"
          >
            <span>{{ option.name }}</span>
            <span class="recipes-page__count-badge recipe-filter-sheet__option-count">
              {{ option.recipes_count ?? '—' }}
            </span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5 12 4 4L19 6" />
            </svg>
          </button>
          <button
            v-if="filterConfigError"
            type="button"
            class="recipes-page__reset"
            @click="loadFilterConfig"
          >
            Încearcă din nou
          </button>
        </template>
        <template v-else>
          <button
            v-for="(group, key) in filterGroups"
            :key="key"
            type="button"
            class="recipe-sheet__option recipe-filter-sheet__row"
            @click="showFilterGroup(key)"
          >
            <span>{{ group.label }}</span>
            <span class="recipe-filter-sheet__summary">{{ group.summary }}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          </button>
        </template>
      </div>

      <footer class="recipe-filter-sheet__footer">
        <AppButton block @click="applyFilters">Afișează rețetele</AppButton>
      </footer>
    </dialog>
  </section>
</template>

<style scoped>
.recipes-page__toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.recipes-page__toolbar-button {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-1);
  min-height: 44px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--radius-pill);
  color: var(--color-text);
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.recipes-page__toolbar-button::before {
  position: absolute;
  inset: var(--space-1) 0;
  z-index: -1;
  border: 1px solid var(--color-border);
  border-radius: inherit;
  background: var(--color-surface);
  content: '';
}

.recipes-page__count-badge {
  display: inline-grid;
  flex: none;
  min-width: 18px;
  min-height: 18px;
  padding-inline: var(--space-1);
  place-items: center;
  border-radius: var(--radius-pill);
  color: var(--color-primary-strong);
  background: var(--color-primary-soft);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  vertical-align: middle;
}

.recipes-page__toolbar-button svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.recipes-page__toolbar-button .recipes-page__sort-chevron {
  width: 12px;
  height: 12px;
}

.recipe-sheet {
  position: fixed;
  inset: auto 0 0;
  width: min(100%, 440px);
  max-width: none;
  max-height: calc(100dvh - max(var(--space-2), env(safe-area-inset-top, 0px)));
  margin: 0 auto;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: var(--radius-md) var(--radius-md) 0 0;
  color: var(--color-text);
  background: var(--color-surface);
}

.recipe-sheet[open] {
  display: flex;
  flex-direction: column;
}

.recipe-sheet::backdrop {
  background: var(--color-overlay);
}

@media (prefers-reduced-motion: no-preference) {
  .recipe-sheet[open] {
    animation: recipe-sheet-enter var(--transition-base) both;
  }
}

@keyframes recipe-sheet-enter {
  from {
    transform: translateY(100%);
  }
}

.recipe-sheet__header {
  position: relative;
  display: grid;
  flex: none;
  min-height: 48px;
  padding: 0 52px;
  place-items: center;
}

.recipe-sheet__header h2 {
  margin: 0;
  font-size: 1rem;
}

.recipe-sheet__header button {
  position: absolute;
  inset-block-start: 2px;
  inset-inline-end: max(var(--space-1), env(safe-area-inset-right, 0px));
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 50%;
  color: var(--color-text-muted);
  background: transparent;
  font-size: 1.4rem;
  cursor: pointer;
}

.recipe-sheet__options {
  min-height: 0;
  margin-bottom: env(safe-area-inset-bottom, 0px);
  padding: 0 max(var(--space-3), env(safe-area-inset-right, 0px)) var(--space-3)
    max(var(--space-3), env(safe-area-inset-left, 0px));
  overflow-y: auto;
  overscroll-behavior: contain;
}

.recipe-sheet__option {
  display: flex;
  min-height: 44px;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-3);
  border-radius: 8px;
  font-size: 0.875rem;
  cursor: pointer;
}

.recipe-sheet__option--selected,
.recipe-filter-sheet__row[aria-pressed='true'] {
  color: var(--color-primary-strong);
  background: var(--color-primary-soft);
  font-weight: 600;
}

.recipe-sheet__option input {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--color-primary-strong);
}

.recipe-sheet--filters {
  --filter-sheet-left: max(var(--space-3), env(safe-area-inset-left, 0px));
  --filter-sheet-right: max(var(--space-3), env(safe-area-inset-right, 0px));
}

.recipe-filter-sheet__header {
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  padding: 0 var(--filter-sheet-right) 0 var(--filter-sheet-left);
}

.recipe-filter-sheet__header button {
  position: static;
  display: grid;
  justify-self: start;
  place-items: center;
}

.recipe-filter-sheet__header .recipe-filter-sheet__reset {
  width: auto;
  justify-self: end;
  padding: 0 var(--space-1);
  color: var(--color-primary-strong);
  font-size: 0.8125rem;
  font-weight: 700;
}

.recipe-sheet--filters .recipe-sheet__options {
  margin-bottom: 0;
  padding-bottom: var(--space-2);
}

.recipe-filter-sheet__row {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: start;
}

.recipe-filter-sheet__row > span:not(.recipes-page__count-badge) {
  min-width: 0;
  overflow-wrap: anywhere;
}

.recipe-filter-sheet__summary {
  margin-inline-start: auto;
  color: var(--color-text-muted);
  text-align: end;
}

.recipe-filter-sheet__option-count {
  margin-inline-start: auto;
}

.recipe-filter-sheet__header svg,
.recipe-filter-sheet__row svg {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.recipe-filter-sheet__row[aria-pressed='false'] svg {
  visibility: hidden;
}

.recipe-filter-sheet__footer {
  flex: none;
  padding: var(--space-2) var(--filter-sheet-right)
    calc(var(--space-3) + env(safe-area-inset-bottom, 0px)) var(--filter-sheet-left);
  border-top: 1px solid var(--color-border);
}

.recipes-page__reset {
  border: 0;
  padding: 8px 0;
  color: #222;
  background: transparent;
  font-weight: 700;
  cursor: pointer;
}
.recipes-page {
  isolation: isolate;
  display: grid;
  min-width: 0;
  min-height: calc(100dvh - 140px);
  align-content: start;
  gap: 4px;
  color: #171717;
  background: #fff;
}

.recipes-page::before {
  position: fixed;
  inset: 0;
  z-index: -1;
  background: #fff;
  pointer-events: none;
  content: '';
}

.recipes-page__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.recipes-page__header p,
.recipes-page__header h1 {
  margin: 0;
}

.recipes-page__header p {
  margin-bottom: var(--space-1);
  color: #222;
  font-size: 11px;
  font-weight: 500;
  text-transform: uppercase;
}

.recipes-page__header h1 {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: 0;
}

.recipes-page__add {
  display: grid;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  place-items: center;
  border-radius: 4px;
  color: #fff;
  font-size: 1.8rem;
  line-height: 1;
  text-decoration: none;
  background: #222;
  box-shadow: none;
}

.recipes-page__search {
  display: grid;
  min-height: 44px;
  padding: 0 10px;
  border: 1px solid #ddd;
  border-radius: 8px;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--space-2);
  background: #fff;
}

.recipes-page__search > span:first-child {
  color: #222;
  font-size: 1.4rem;
  font-weight: 800;
}

.recipes-page__search input {
  min-width: 0;
  height: 42px;
  padding: 0;
  border: 0;
  color: #171717;
  background: transparent;
  outline: 0;
  font-size: 14px;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
}

.recipes-page__count {
  margin: 0 0 0 auto;
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: right;
  color: #777;
  font-size: 12px;
  font-weight: 400;
}

.recipes-page__list,
.recipes-page__skeletons {
  display: grid;
  gap: 0;
}

.recipe-skeleton {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  align-items: center;
  height: 64px;
  padding: 7px 0;
  gap: 8px;
  border-bottom: 1px solid #e9e9e9;
  background: #fff;
}
.recipe-skeleton > span {
  width: 48px;
  height: 48px;
  border-radius: 3px;
  background: #eee;
}
.recipe-skeleton div {
  display: grid;
  gap: 7px;
}
.recipe-skeleton div span {
  height: 10px;
  background: #eee;
}
.recipe-skeleton div span:nth-child(2) {
  width: 65%;
}
.recipe-skeleton div span:nth-child(3) {
  display: none;
}

.recipes-state {
  display: grid;
  min-height: 180px;
  place-content: center;
  justify-items: center;
  gap: var(--space-3);
  text-align: center;
}

.recipes-state h2,
.recipes-state p {
  margin: 0;
}

.recipes-state h2 {
  max-width: 340px;
  font-size: 1.2rem;
}

.recipes-state p {
  color: #777;
}

.recipes-state__add {
  min-height: 46px;
  padding: 0 var(--space-4);
  border-radius: 8px;
  color: #fff;
  font-weight: 780;
  line-height: 46px;
  text-decoration: none;
  background: #222;
}

.recipes-page__more-error {
  margin: 0;
  color: #555;
  font-size: 0.82rem;
  text-align: center;
}

.recipes-page__search:focus-within {
  border-color: #555;
}
.recipes-page__search {
  background: #fafafa;
  border-radius: 4px;
}
.recipes-page__header p {
  margin-bottom: 2px;
}
.recipes-page__add {
  color: #222;
  background: #f3f3f3;
}
.recipes-state h2 span {
  filter: grayscale(1);
}
.recipes-state p {
  font-size: 12px;
}
.recipes-page > :deep(.app-button),
.recipes-state :deep(.app-button) {
  min-height: 44px;
  border-color: #ddd;
  border-radius: 4px;
  color: #333;
  background: #fff;
  box-shadow: none;
  font-size: 13px;
}
.recipes-page :deep(.app-button__spinner) {
  border-color: #ddd;
  border-top-color: #555;
}
.recipes-page button:focus-visible,
.recipes-page a:focus-visible {
  outline: 2px solid #555;
  outline-offset: 2px;
}
</style>
