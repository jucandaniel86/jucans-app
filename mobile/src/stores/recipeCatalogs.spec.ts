// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope } from 'vue'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { authorsApi } from '@/services/authorsApi'
import { dietsApi } from '@/services/dietsApi'
import { foodApi } from '@/services/foodApi'
import { useAuthStore } from '@/stores/auth'
import { useFoodTagsStore } from '@/stores/foodTags'
import { useMealTypesStore } from '@/stores/mealTypes'
import { useNotificationStore } from '@/stores/notifications'
import { useRecipeAuthorsStore } from '@/stores/recipeAuthors'
import { useRecipeDraft } from '@/composables/useRecipeDraft'
import AdminAuthorsView from '@/views/AdminAuthorsView.vue'
import type { Author } from '@/types/authors'
import type { FoodTag } from '@/types/food'

vi.mock('@/services/authorsApi', () => ({
  authorsApi: { list: vi.fn(), save: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/services/dietsApi', () => ({
  dietsApi: { getDailyStructureConfig: vi.fn() },
}))
vi.mock('@/services/foodApi', () => ({
  foodApi: {
    listTags: vi.fn(),
    createTag: vi.fn(),
    updateTag: vi.fn(),
    getConfig: vi.fn(),
    createRecipe: vi.fn(),
    updateRecipe: vi.fn(),
  },
}))

function author(id: number, name: string): Author {
  return {
    id,
    name,
    youtube_link: null,
    website_link: null,
    icon: null,
    icon_url: null,
    created_at: null,
    updated_at: null,
  }
}

const tags: FoodTag[] = [
  { id: 2, name: 'Cină', normalized_name: 'cina', emoji: null, recipe_count: 0 },
  { id: 5, name: 'Pui', normalized_name: 'pui', emoji: null, recipe_count: 7 },
]
const creator = author(4, 'Maria')
const structures = [{ id: 1, name: 'Mic dejun', slug: 'mic-dejun' }]
let scope: ReturnType<typeof effectScope>

function deferred<T>() {
  let resolve!: (result: T) => void
  const promise = new Promise<T>((finish) => {
    resolve = finish
  })
  return { resolve, promise }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  useAuthStore().user = { id: 1, username: 'admin', avatar: null, is_admin: true }
  vi.mocked(authorsApi.list).mockResolvedValue({ data: [creator] })
  vi.mocked(foodApi.listTags).mockResolvedValue({ data: tags })
  vi.mocked(dietsApi.getDailyStructureConfig).mockResolvedValue({ data: structures })
  vi.mocked(foodApi.getConfig).mockResolvedValue({ units: {} })
  scope = effectScope()
})
afterEach(() => scope.stop())

const catalogs = [
  { useStore: useRecipeAuthorsStore, read: vi.mocked(authorsApi.list) },
  { useStore: useFoodTagsStore, read: vi.mocked(foodApi.listTags) },
  { useStore: useMealTypesStore, read: vi.mocked(dietsApi.getDailyStructureConfig) },
]

describe.each(catalogs)('$useStore.$id', ({ useStore, read }) => {
  it('shares a successful empty response across concurrent and later consumers', async () => {
    const response = deferred<{ data: [] }>()
    read.mockReturnValueOnce(response.promise)
    const catalog = useStore()
    const loads = Promise.all([catalog.load(), useStore().load()])
    await flushPromises()
    expect(read).toHaveBeenCalledTimes(1)
    response.resolve({ data: [] })
    await loads
    await catalog.load()
    expect(catalog.status).toBe('ready')
    expect(catalog.data).toEqual([])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('requires an explicit retry after a failed request', async () => {
    const failure = new Error('Unavailable')
    read.mockRejectedValueOnce(failure)
    const catalog = useStore()
    await expect(catalog.load()).rejects.toBe(failure)
    await expect(catalog.load()).rejects.toBe(failure)
    expect(read).toHaveBeenCalledTimes(1)
    await Promise.all([catalog.retry(), catalog.retry()])
    expect(read).toHaveBeenCalledTimes(2)
    expect(catalog.status).toBe('ready')
  })
})

it('shares editor catalogs across drafts, and reflects author CRUD without a reload or draft reset', async () => {
  const authors = useRecipeAuthorsStore()
  const draft = scope.run(useRecipeDraft)!
  const anotherDraft = scope.run(useRecipeDraft)!
  await Promise.all([authors.load(), draft.loadOptions(), anotherDraft.loadOptions()])
  draft.recipe.authorId = String(creator.id)
  draft.recipe.dailyStructureIds = [1]
  draft.recipe.tagIds = [5]
  draft.recipe.name = 'Saved draft text'
  const newAuthor = author(9, 'Ana')
  vi.mocked(authorsApi.save).mockResolvedValueOnce({ data: newAuthor })
  await authors.save(null, new FormData())
  expect(draft.authors.value).toEqual([newAuthor, creator])
  expect(anotherDraft.authors.value).toEqual(draft.authors.value)

  const renamed = { ...creator, name: 'Ada', website_link: 'https://example.test/' }
  vi.mocked(authorsApi.save).mockResolvedValueOnce({ data: renamed })
  await authors.save(creator.id, new FormData())
  expect(draft.authors.value).toEqual([renamed, newAuthor])
  vi.mocked(authorsApi.remove).mockRejectedValueOnce(new Error('Denied'))
  await expect(authors.remove(9)).rejects.toThrow('Denied')
  expect(draft.authors.value).toEqual([renamed, newAuthor])
  await authors.remove(9)
  expect(draft.authors.value).toEqual([renamed])
  expect(draft.recipe).toMatchObject({
    name: 'Saved draft text',
    authorId: String(creator.id),
    tagIds: [5],
    dailyStructureIds: [1],
  })

  const reopened = scope.run(useRecipeDraft)!
  await reopened.loadOptions()
  expect(reopened.authors.value).toEqual([renamed])
  expect(reopened.dailyStructures.value).toEqual(structures)
  expect(reopened.tags.value).toEqual(tags)
  expect(authorsApi.list).toHaveBeenCalledTimes(1)
  expect(foodApi.listTags).toHaveBeenCalledTimes(1)
  expect(dietsApi.getDailyStructureConfig).toHaveBeenCalledTimes(1)
})

it('merges confirmed author writes over an older GET without discarding other rows', async () => {
  const authors = useRecipeAuthorsStore()
  const response = deferred<{ data: Author[] }>()
  vi.mocked(authorsApi.list).mockReturnValueOnce(response.promise)
  const pending = authors.load()
  await flushPromises()
  const updated = author(4, 'Ana')
  const inserted = author(11, 'Ștefan')
  vi.mocked(authorsApi.save)
    .mockResolvedValueOnce({ data: updated })
    .mockResolvedValueOnce({ data: inserted })
  await authors.save(4, new FormData())
  await authors.save(null, new FormData())
  await authors.remove(6)
  response.resolve({ data: [author(7, 'Dan'), creator, author(6, 'Radu')] })
  await pending
  expect(authors.data).toEqual([updated, author(7, 'Dan'), inserted])
  expect(authorsApi.list).toHaveBeenCalledTimes(1)
})

it('uses the same confirmed author state in administration and the recipe editor', async () => {
  const draft = scope.run(useRecipeDraft)!
  const wrapper = mount(AdminAuthorsView, {
    global: {
      stubs: {
        AppModal: { props: ['modelValue'], template: '<div v-if="modelValue"><slot /></div>' },
      },
    },
  })
  try {
    await draft.loadOptions()
    await flushPromises()
    expect(wrapper.get('.admin-authors__row').text()).toContain(creator.name)
    await wrapper.get('.admin-authors__header button').trigger('click')
    await wrapper.get('.admin-authors__form input').setValue('Ana')
    const created = author(12, 'Ana')
    vi.mocked(authorsApi.save).mockResolvedValueOnce({ data: created })
    await wrapper.get('.admin-authors__form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAll('.admin-authors__row strong').map((row) => row.text())).toEqual([
      'Ana',
      creator.name,
    ])
    expect(draft.authors.value).toEqual([created, creator])

    vi.spyOn(useNotificationStore(), 'confirm').mockResolvedValue(true)
    await wrapper.get('.admin-authors__row button:last-child').trigger('click')
    await flushPromises()
    expect(draft.authors.value).toEqual([creator])
    expect(authorsApi.remove).toHaveBeenCalledWith(created.id)
    expect(authorsApi.list).toHaveBeenCalledTimes(1)
  } finally {
    wrapper.unmount()
  }
})

it('upserts an existing tag from inline creation and preserves positive and zero counts across writes', async () => {
  const store = useFoodTagsStore()
  const draft = scope.run(useRecipeDraft)!
  await draft.loadOptions()
  vi.mocked(foodApi.createTag).mockResolvedValue({
    data: { id: 5, name: 'Pui', normalized_name: 'pui', emoji: '🐔' },
  })
  expect(await draft.createTag({ name: ' Pui ', emoji: '🐔' })).toBe(true)
  expect(await draft.createTag({ name: 'Pui', emoji: '🐔' })).toBe(true)
  expect(draft.recipe.tagIds).toEqual([5])
  expect(store.data).toHaveLength(2)
  expect(store.data[1]?.recipe_count).toBe(7)
  expect(foodApi.createTag).toHaveBeenCalledWith({ name: 'Pui', emoji: '🐔' })
  vi.mocked(foodApi.updateTag).mockResolvedValueOnce({
    data: { id: 2, name: 'Supă', normalized_name: 'supa', emoji: null },
  })
  await store.update(2, { name: 'Supă' })
  expect(store.data.map((tag) => [tag.name, tag.recipe_count])).toEqual([
    ['Pui', 7],
    ['Supă', 0],
  ])
  const before = store.data
  vi.mocked(foodApi.updateTag).mockRejectedValueOnce(new Error('Denied'))
  await expect(store.update(2, { name: 'Something' })).rejects.toThrow('Denied')
  expect(store.data).toBe(before)
  await store.loadWithCounts()
  expect(foodApi.listTags).toHaveBeenCalledTimes(1)
})

it('revalidates unknown new tag counts only for Home, and keeps writes newer than the GET', async () => {
  const store = useFoodTagsStore()
  const response = deferred<{ data: FoodTag[] }>()
  vi.mocked(foodApi.listTags).mockReturnValueOnce(response.promise)
  const pending = store.load()
  await flushPromises()
  const tag = { id: 9, name: 'Rapid', normalized_name: 'rapid', emoji: null }
  vi.mocked(foodApi.createTag).mockResolvedValueOnce({ data: tag })
  await store.create({ name: tag.name, emoji: null })
  response.resolve({ data: tags })
  await pending
  expect(store.data.map(({ id }) => id)).toEqual([2, 5, 9])
  expect(store.data.at(-1)?.recipe_count).toBeUndefined()
  await store.load()
  expect(foodApi.listTags).toHaveBeenCalledTimes(1)
  vi.mocked(foodApi.listTags).mockResolvedValueOnce({
    data: [...tags, { ...tag, recipe_count: 0 }],
  })
  await Promise.all([store.loadWithCounts(), store.loadWithCounts()])
  expect(store.data.at(-1)?.recipe_count).toBe(0)
  expect(foodApi.listTags).toHaveBeenCalledTimes(2)
})

it('marks counts stale after an accepted recipe save, but not after validation failure', async () => {
  const store = useFoodTagsStore()
  const draft = scope.run(useRecipeDraft)!
  await draft.loadOptions()
  expect(await draft.save()).toBe(false)
  expect(store.countsCurrent).toBe(true)
  draft.recipe.name = 'Supă'
  draft.recipe.tagIds = [5]
  vi.mocked(foodApi.createRecipe).mockResolvedValueOnce({ data: { id: 21, name: 'Supă' } })
  expect(await draft.save()).toBe(true)
  expect(store.countsCurrent).toBe(false)
  expect(store.data[1]?.recipe_count).toBe(7)
  await draft.loadOptions()
  expect(foodApi.listTags).toHaveBeenCalledTimes(1)
  vi.mocked(foodApi.listTags).mockResolvedValueOnce({
    data: [tags[0]!, { ...tags[1]!, recipe_count: 8 }],
  })
  await store.loadWithCounts()
  expect(store.countsCurrent).toBe(true)
  expect(store.data[1]?.recipe_count).toBe(8)

  draft.recipe.tagIds = []
  vi.mocked(foodApi.updateRecipe).mockResolvedValueOnce({
    data: {
      id: 21,
      name: 'Supă',
      description: null,
      image: null,
      image_url: null,
      url: null,
      author: null,
      author_id: null,
      creator: { id: 1, username: 'admin', avatar: null },
      consumption_days: 1,
      tags: [],
      daily_structures: [],
      ingredients: [],
      is_favorite: false,
      created_at: null,
      updated_at: null,
    },
  })
  expect(await draft.save(21)).toBe(true)
  expect(store.countsCurrent).toBe(false)
  expect(foodApi.listTags).toHaveBeenCalledTimes(2)
})

it('retains usable editor definitions when a Home count refresh fails', async () => {
  const store = useFoodTagsStore()
  await store.load()
  store.invalidateRecipeCounts()
  vi.mocked(foodApi.listTags).mockRejectedValueOnce(new Error('Counts unavailable'))
  await expect(store.loadWithCounts()).rejects.toThrow('Counts unavailable')
  expect(store.countsCurrent).toBe(false)
  const editor = scope.run(useRecipeDraft)!
  await editor.loadOptions()
  expect(editor.tags.value).toEqual(tags)
  expect(editor.optionsError.value).toBe('')
  expect(foodApi.listTags).toHaveBeenCalledTimes(2)
  await store.loadWithCounts(true)
  expect(store.countsCurrent).toBe(true)
  expect(foodApi.listTags).toHaveBeenCalledTimes(3)
})

it('clears new catalogs on account replacement and ignores late reads and mutation responses', async () => {
  const auth = useAuthStore()
  const authors = useRecipeAuthorsStore()
  const foodTags = useFoodTagsStore()
  const mealTypes = useMealTypesStore()
  await Promise.all([authors.load(), foodTags.load(), mealTypes.load()])
  const tagResponse = deferred<{ data: FoodTag[] }>()
  const authorResponse = deferred<{ data: Author }>()
  foodTags.invalidate()
  vi.mocked(foodApi.listTags).mockReturnValueOnce(tagResponse.promise)
  vi.mocked(authorsApi.save).mockReturnValueOnce(authorResponse.promise)
  const read = foodTags.load()
  const write = authors.save(null, new FormData())
  await flushPromises()
  auth.user = { id: 2, username: 'other', avatar: null, is_admin: false }
  expect([authors.data, foodTags.data, mealTypes.data]).toEqual([[], [], []])
  vi.mocked(foodApi.listTags).mockResolvedValueOnce({ data: [] })
  await foodTags.load()
  authorResponse.resolve({ data: creator })
  tagResponse.resolve({ data: tags })
  await Promise.all([read, write])
  expect([authors.data, foodTags.data, mealTypes.data]).toEqual([[], [], []])
  await auth.logout()
  expect([authors.status, foodTags.status, mealTypes.status]).toEqual(['idle', 'idle', 'idle'])
})
