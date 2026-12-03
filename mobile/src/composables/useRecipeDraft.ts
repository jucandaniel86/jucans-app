import { computed, onScopeDispose, reactive, ref } from 'vue'

import {
  buildRecipePayload,
  associateExistingIngredient,
  createManualIngredient,
  mapRecipeIngredients,
  mapResolverResults,
  mapIngredientApiErrors,
  selectExistingCandidate,
  selectNewCandidate,
  validateRecipeDraft,
  type IngredientDraftError,
} from '@/composables/recipeDraft'
import { ApiError } from '@/services/api'
import { foodApi } from '@/services/foodApi'
import { useAuthStore } from '@/stores/auth'
import { useFoodTagsStore } from '@/stores/foodTags'
import { useMealTypesStore } from '@/stores/mealTypes'
import { useRecipeAuthorsStore } from '@/stores/recipeAuthors'
import { useRecipeFiltersStore } from '@/stores/recipeFilters'
import { useFoodUnitsStore } from '@/stores/foodUnits'
import { useNotificationStore } from '@/stores/notifications'
import { actionErrorMessage } from '@/utils/actionError'
import type {
  CreatedRecipe,
  ExistingIngredient,
  FoodTagPayload,
  IngredientReviewDraft,
  RecipeDetail,
  RecipeDraft,
} from '@/types/food'

function friendlyRequestError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status === 0) {
    return error.message
  }

  if (error instanceof ApiError && error.status === 422) {
    return 'Verifică informațiile introduse și încearcă din nou.'
  }

  return fallback
}

function sameIds(previous?: { id: number }[], current?: { id: number }[]): boolean {
  return (
    previous !== undefined &&
    current !== undefined &&
    previous.length === current.length &&
    previous.every(({ id }) => current.some((item) => item.id === id))
  )
}

export function useRecipeDraft() {
  const recipe = reactive<RecipeDraft>({
    name: '',
    description: '',
    url: '',
    tagIds: [],
    authorId: '',
    consumptionDays: '1',
    dailyStructureIds: [],
  })
  const imageFile = ref<File | null>(null)
  const imagePreviewUrl = ref<string | null>(null)
  const existingImageUrl = ref<string | null>(null)
  const imageRemovalRequested = ref(false)
  const rawIngredients = ref('')
  const reviewIngredients = ref<IngredientReviewDraft[]>([])
  const auth = useAuthStore()
  const foodTags = useFoodTagsStore()
  const recipeFilters = useRecipeFiltersStore()
  const recipeAuthors = useRecipeAuthorsStore()
  const mealTypes = useMealTypesStore()
  const tags = computed(() => foodTags.data)
  const authors = computed(() => recipeAuthors.data)
  const dailyStructures = computed(() => mealTypes.data)
  const foodUnits = useFoodUnitsStore()
  const units = computed(() => foodUnits.data)
  const loadingOptions = ref(true)
  const processingIngredients = ref(false)
  const creatingTag = ref(false)
  const saving = ref(false)
  const optionsError = ref('')
  const resolverError = ref('')
  const tagError = ref('')
  const saveError = ref('')
  const nameError = ref('')
  const urlError = ref('')
  const imageError = ref('')
  const ingredientErrors = ref<Record<string, IngredientDraftError>>({})
  const associationErrors = ref<Record<string, string>>({})
  const associatingKey = ref<string | null>(null)
  const savedRecipe = ref<CreatedRecipe | null>(null)
  let localImageUrl: string | null = null
  let originalRecipe: RecipeDetail | undefined

  function revokeImagePreview(): void {
    if (localImageUrl) URL.revokeObjectURL(localImageUrl)
    localImageUrl = null
  }

  function selectImage(file: File): void {
    const supportedTypes = ['image/jpeg', 'image/png', 'image/webp']

    if (!supportedTypes.includes(file.type)) {
      imageError.value = 'Alege o imagine JPG, PNG sau WebP.'
      return
    }

    if (file.size > 8 * 1024 * 1024) {
      imageError.value = 'Imaginea poate avea cel mult 8 MB.'
      return
    }

    revokeImagePreview()
    imageFile.value = file
    localImageUrl = URL.createObjectURL(file)
    imagePreviewUrl.value = localImageUrl
    imageRemovalRequested.value = false
    imageError.value = ''
  }

  function removeImage(): void {
    revokeImagePreview()
    imageFile.value = null
    imagePreviewUrl.value = null
    imageRemovalRequested.value = existingImageUrl.value !== null
    imageError.value = ''
  }

  function hydrateRecipe(existingRecipe: RecipeDetail): void {
    originalRecipe = existingRecipe
    revokeImagePreview()
    Object.assign(recipe, {
      name: existingRecipe.name,
      description: existingRecipe.description ?? '',
      url: existingRecipe.url ?? '',
      tagIds: existingRecipe.tags.map((tag) => tag.id),
      authorId: existingRecipe.author_id ? String(existingRecipe.author_id) : '',
      consumptionDays: String(existingRecipe.consumption_days ?? 1),
      dailyStructureIds: (existingRecipe.daily_structures ?? []).map((item) => item.id),
    })
    reviewIngredients.value = mapRecipeIngredients(existingRecipe.ingredients)
    for (const draft of reviewIngredients.value) {
      void foodApi.searchIngredients(draft.name).then((response) => {
        const ingredient = response.data.find((item) => item.id === draft.ingredientId)
        const current = reviewIngredients.value.find((item) => item.key === draft.key)
        if (ingredient && current?.ingredientId === ingredient.id && current.defaultUnit === undefined) {
          current.defaultUnit = ingredient.default_unit
        }
      }).catch(() => {
        // The recipe remains editable if the optional conversion lookup fails.
      })
    }
    imageFile.value = null
    existingImageUrl.value = existingRecipe.image_url
    imagePreviewUrl.value = existingRecipe.image_url
    imageRemovalRequested.value = false
    imageError.value = ''
    ingredientErrors.value = {}
    associationErrors.value = {}
    saveError.value = ''
  }

  onScopeDispose(revokeImagePreview)

  const unitOptions = computed(() =>
    Object.entries(units.value).map(([key, unit]) => ({
      value: key,
      label: unit.label ? `${unit.name} (${unit.label})` : unit.name,
    })),
  )
  const hasImage = computed(() => imagePreviewUrl.value !== null)

  async function loadOptions(retry = false): Promise<void> {
    loadingOptions.value = true
    optionsError.value = ''

    try {
      await Promise.all([
        retry ? foodUnits.retry() : foodUnits.load(),
        retry ? foodTags.retry() : foodTags.load(),
        retry ? mealTypes.retry() : mealTypes.load(),
        retry ? recipeAuthors.retry() : recipeAuthors.load(),
      ])
    } catch (error) {
      optionsError.value = friendlyRequestError(
        error,
        'Nu am putut încărca tag-urile, unitățile, tipurile de masă și autorii. Încearcă din nou.',
      )
    } finally {
      loadingOptions.value = false
    }
  }

  async function processIngredients(): Promise<void> {
    const lines = rawIngredients.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)

    resolverError.value = ''

    if (lines.length === 0) {
      resolverError.value = 'Lipește sau scrie cel puțin un ingredient.'
      return
    }

    processingIngredients.value = true

    try {
      const response = await foodApi.resolveIngredients(lines)
      reviewIngredients.value = mapResolverResults(response.data)
      ingredientErrors.value = {}
      associationErrors.value = {}
    } catch (error) {
      resolverError.value = friendlyRequestError(
        error,
        'Nu am putut procesa ingredientele. Textul tău a rămas neschimbat.',
      )
    } finally {
      processingIngredients.value = false
    }
  }

  async function createTag(payload: FoodTagPayload): Promise<boolean> {
    creatingTag.value = true
    tagError.value = ''

    try {
      const tag = await foodTags.create({
        name: payload.name.trim(),
        emoji: payload.emoji,
      })
      if (!recipe.tagIds.includes(tag.id)) recipe.tagIds.push(tag.id)

      return true
    } catch (error) {
      tagError.value = friendlyRequestError(error, 'Nu am putut salva tag-ul.')
      return false
    } finally {
      creatingTag.value = false
    }
  }

  function toggleTag(tagId: number): void {
    const index = recipe.tagIds.indexOf(tagId)

    if (index === -1) {
      recipe.tagIds.push(tagId)
    } else {
      recipe.tagIds.splice(index, 1)
    }
  }

  function updateIngredient(updated: IngredientReviewDraft): void {
    const index = reviewIngredients.value.findIndex((ingredient) => ingredient.key === updated.key)

    if (index === -1) return

    const current = reviewIngredients.value[index]
    if (!current) return

    reviewIngredients.value[index] = {
      ...current,
      ...updated,
      resolution:
        current.resolution !== 'pending' && updated.resolution === 'pending'
          ? current.resolution
          : updated.resolution,
      ingredientId:
        current.resolution !== 'pending' && updated.resolution === 'pending'
          ? current.ingredientId
          : updated.ingredientId,
      name:
        current.resolution === 'existing' && updated.resolution === 'pending'
          ? current.name
          : updated.name,
      unit:
        current.resolution === 'existing' && updated.resolution === 'pending'
          ? current.unit
          : updated.unit,
    }
    delete ingredientErrors.value[updated.key]
    delete associationErrors.value[updated.key]
  }

  function chooseCandidate(key: string, candidate: ExistingIngredient): void {
    const draft = reviewIngredients.value.find((ingredient) => ingredient.key === key)
    if (draft) updateIngredient(selectExistingCandidate(draft, candidate))
  }

  function chooseNewIngredient(key: string): void {
    const draft = reviewIngredients.value.find((ingredient) => ingredient.key === key)
    if (draft) updateIngredient(selectNewCandidate(draft))
  }

  async function associateIngredient(key: string, ingredient: ExistingIngredient): Promise<void> {
    const index = reviewIngredients.value.findIndex((item) => item.key === key)
    const draft = reviewIngredients.value[index]

    if (!draft || associatingKey.value) return

    associatingKey.value = key
    delete associationErrors.value[key]

    try {
      const response = await foodApi.associateIngredient(draft.name.trim(), ingredient.id)
      reviewIngredients.value[index] = associateExistingIngredient(draft, response.data.ingredient)
      delete ingredientErrors.value[key]
    } catch {
      associationErrors.value[key] =
        'Nu am putut salva asocierea. Verifică ingredientul și încearcă din nou.'
    } finally {
      associatingKey.value = null
    }
  }

  function addIngredient(): void {
    reviewIngredients.value.push(createManualIngredient())
  }

  function removeIngredient(key: string): void {
    reviewIngredients.value = reviewIngredients.value.filter((ingredient) => ingredient.key !== key)
    delete ingredientErrors.value[key]
    delete associationErrors.value[key]
  }

  async function save(recipeId: number | null = null): Promise<boolean> {
    saveError.value = ''
    const validation = validateRecipeDraft(
      recipe,
      reviewIngredients.value,
      Object.keys(units.value),
    )

    nameError.value = validation.name
    urlError.value = validation.url
    ingredientErrors.value = validation.ingredients

    if (!validation.valid || imageError.value) {
      saveError.value = 'Mai sunt câteva lucruri de verificat înainte de salvare.'
      return false
    }

    saving.value = true
    const session = auth.sessionRevision
    const userId = auth.user?.id

    try {
      const payload = buildRecipePayload(recipe, reviewIngredients.value)
      // The editor sends the complete tag assignment on update, including removals.
      const mayChangeTagCounts = recipeId !== null || payload.tags.length > 0
      const sameSession = () => auth.sessionRevision === session && auth.user?.id === userId
      if (recipeId) {
        const { data } = await foodApi.updateRecipe(recipeId, payload, {
          image: imageFile.value,
          removeImage: imageRemovalRequested.value,
        })
        if (sameSession()) {
          const previous = originalRecipe?.id === recipeId ? originalRecipe : undefined
          if (
            !previous ||
            previous.author_id !== data.author_id ||
            !sameIds(previous.tags, data.tags) ||
            !sameIds(previous.daily_structures, data.daily_structures)
          ) {
            recipeFilters.recipeAssignmentsChanged(data.is_favorite)
          }
          originalRecipe = data
        }
        savedRecipe.value = data
      } else {
        const applyCreation = recipeFilters.prepareRecipeCreation()
        const { data } = await foodApi.createRecipe(payload, imageFile.value)
        if (sameSession()) applyCreation(payload)
        savedRecipe.value = data
      }
      if (mayChangeTagCounts && sameSession()) foodTags.invalidateRecipeCounts()
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        const apiIngredientErrors = mapIngredientApiErrors(error.errors, reviewIngredients.value)

        if (Object.keys(apiIngredientErrors).length > 0) {
          ingredientErrors.value = {
            ...ingredientErrors.value,
            ...apiIngredientErrors,
          }
          saveError.value = 'Verifică ingredientele marcate cu roșu.'
          return false
        }
        saveError.value = friendlyRequestError(error, 'Verifică informațiile introduse și încearcă din nou.')
        return false
      }

      useNotificationStore().error(
        actionErrorMessage(
          error,
          'Nu am putut salva rețeta. Toate informațiile tale sunt încă aici.',
        ),
      )
      return false
    } finally {
      saving.value = false
    }
  }

  function startAnotherRecipe(): void {
    originalRecipe = undefined
    Object.assign(recipe, {
      name: '',
      description: '',
      url: '',
      tagIds: [],
      authorId: '',
      consumptionDays: '1',
      dailyStructureIds: [],
    })
    revokeImagePreview()
    imageFile.value = null
    imagePreviewUrl.value = null
    existingImageUrl.value = null
    imageRemovalRequested.value = false
    rawIngredients.value = ''
    reviewIngredients.value = []
    savedRecipe.value = null
    saveError.value = ''
    nameError.value = ''
    urlError.value = ''
    imageError.value = ''
    ingredientErrors.value = {}
    associationErrors.value = {}
    associatingKey.value = null
  }

  return {
    recipe,
    imageFile,
    imagePreviewUrl,
    hasImage,
    imageRemovalRequested,
    rawIngredients,
    reviewIngredients,
    tags,
    dailyStructures,
    authors,
    units,
    unitOptions,
    loadingOptions,
    processingIngredients,
    creatingTag,
    saving,
    optionsError,
    resolverError,
    tagError,
    saveError,
    nameError,
    urlError,
    imageError,
    ingredientErrors,
    associationErrors,
    associatingKey,
    savedRecipe,
    loadOptions,
    processIngredients,
    createTag,
    toggleTag,
    updateIngredient,
    chooseCandidate,
    chooseNewIngredient,
    associateIngredient,
    addIngredient,
    removeIngredient,
    save,
    startAnotherRecipe,
    selectImage,
    removeImage,
    hydrateRecipe,
  }
}
