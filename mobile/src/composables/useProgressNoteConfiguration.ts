import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ApiError } from '@/services/api'
import { useProjectConfigurationStore } from '@/stores/projectConfiguration'
import type {
  NoteConfigurationField,
  NoteCurrentState,
  NoteFieldEntry,
  NoteFieldValue,
  ProgressNote,
} from '@/types/projectProgress'
import {
  compactNoteNumber,
  sameNoteValue,
  scaledNoteNumber,
  validateNoteField,
} from '@/utils/progressNoteFields'

export function useProgressNoteConfiguration(
  projectId: number,
  initial?: ProgressNote,
  accessChanged?: () => void,
) {
  const config = useProjectConfigurationStore()
  const types = computed(() =>
    (config.knownTypes(projectId) ?? []).filter(
      (type) => type.project_id === projectId && !type.archived_at,
    ),
  )
  const typeId = ref<number | null>(initial?.note_type_id ?? null)
  const fields = ref<NoteConfigurationField[]>(initial?.configuration?.fields ?? [])
  const current = ref<NoteCurrentState | null>(initial?.current_configuration_state ?? null)
  const values = reactive<Record<number, NoteFieldValue>>({})
  const originals = new Map((initial?.values ?? []).map((item) => [item.field_id, item.value]))
  for (const field of fields.value) {
    const saved = originals.get(field.field_id) ?? null
    values[field.field_id] =
      field.definition.type === 'number' && typeof saved === 'string'
        ? compactNoteNumber(saved)
        : saved
  }
  const typesLoading = ref(!initial)
  const fieldsLoading = ref(Boolean(initial?.note_type_id && initial.configuration))
  const typesError = ref('')
  const fieldsError = ref(
    initial?.note_type_id && !initial.configuration
      ? 'Configurația salvată a notei nu este disponibilă. Redeschide nota după reîncărcarea jurnalului.'
      : '',
  )
  const acceptedLegacy = ref(false)
  const fieldErrors = ref<Record<number, string>>({})
  let initialized = Boolean(initial)
  let sequence = 0
  let liveSequence = 0
  let disposed = false
  const selectedType = computed(() => types.value.find((type) => type.id === typeId.value))
  const template = computed(() =>
    initial?.note_type_id
      ? (initial.configuration?.note_type.template ?? null)
      : (selectedType.value?.template ?? null),
  )
  const ready = computed(
    () =>
      (Boolean(initial && typeId.value === null) || !typesLoading.value) &&
      (!typesError.value || acceptedLegacy.value || Boolean(initial && typeId.value === null)) &&
      (Boolean(initial?.note_type_id) || typeId.value === null || Boolean(selectedType.value)) &&
      !fieldsLoading.value &&
      !fieldsError.value,
  )
  const hasValues = computed(() => fields.value.some((field) => values[field.field_id] !== null))
  function snapshot() {
    return {
      type_id: typeId.value,
      values: fields.value
        .filter((field) => values[field.field_id] !== null)
        .map((field) => {
          const value = values[field.field_id] ?? null
          return {
            field_id: field.field_id,
            value:
              field.definition.type === 'number' && typeof value === 'string'
                ? (scaledNoteNumber(value)?.toString() ?? value)
                : value,
          }
        }),
    }
  }
  async function configuredFields(
    id: number,
    mode: 'load' | 'refresh' = 'load',
  ): Promise<NoteConfigurationField[]> {
    const associations = await config.noteTypeFields(projectId, id, mode)
    const applicable = associations.data.filter(
      (row) => row.field.project_id === projectId && !row.field.archived_at,
    )
    return Promise.all(
      applicable.map(async (row) => ({
        field_id: row.field_id,
        association_id: row.id,
        required: row.required,
        sort_order: row.sort_order,
        definition: row.field,
        options:
          row.field.type === 'select'
            ? (await config.options(projectId, row.field_id, mode)).data
            : [],
      })),
    )
  }
  async function selectType(id: number | null, mode: 'load' | 'refresh' = 'load'): Promise<void> {
    if (initial?.note_type_id) return
    const request = ++sequence
    typeId.value = id
    fields.value = []
    current.value = null
    fieldErrors.value = {}
    fieldsError.value = ''
    for (const key of Object.keys(values)) delete values[Number(key)]
    if (id === null) {
      fieldsLoading.value = false
      return
    }
    fieldsLoading.value = true
    try {
      const configured = await configuredFields(id, mode)
      if (disposed || request !== sequence) return
      applyConfiguration(configured)
    } catch (failure) {
      if (!disposed && request === sequence) {
        if (failure instanceof ApiError && failure.status === 403) accessChanged?.()
        fieldsError.value =
          failure instanceof Error
            ? failure.message
            : 'Nu am putut încărca câmpurile. Încearcă din nou.'
      }
    } finally {
      if (!disposed && request === sequence) fieldsLoading.value = false
    }
  }
  function applyConfiguration(configured: NoteConfigurationField[]): void {
    const historical = initial?.configuration?.fields ?? []
    const capturedIds = new Set(historical.map((field) => field.field_id))
    const active = new Map(configured.map((field) => [field.field_id, field]))
    // Saved definitions, option labels and values remain tied to the historical snapshot.
    fields.value = [
      ...historical.map((field) => ({
        ...field,
        required: active.get(field.field_id)?.required ?? field.required,
      })),
      ...configured.filter((field) => !capturedIds.has(field.field_id)),
    ]
    for (const field of fields.value) {
      if (Object.prototype.hasOwnProperty.call(values, field.field_id)) continue
      const saved = originals.get(field.field_id) ?? null
      values[field.field_id] =
        field.definition.type === 'number' && typeof saved === 'string'
          ? compactNoteNumber(saved)
          : saved
    }
    current.value = {
      note_type_archived_at: initial?.current_configuration_state?.note_type_archived_at ?? null,
      fields: [
        ...(initial?.current_configuration_state?.fields ?? []).filter(
          (field) => !active.has(field.field_id),
        ),
        ...configured.map((field) => ({
          field_id: field.field_id,
          type: field.definition.type,
          unit: field.definition.unit,
          archived_at: field.definition.archived_at,
          options: field.options.map(({ id, archived_at }) => ({ id, archived_at })),
        })),
      ],
    }
  }
  async function loadTypes(mode: 'load' | 'retry' | 'refresh' = 'load'): Promise<void> {
    if (initial?.note_type_id) {
      if (!initial.configuration) return
      const request = ++sequence
      fieldsLoading.value = true
      fieldsError.value = ''
      try {
        const configured = await configuredFields(
          initial.note_type_id,
          mode === 'load' ? 'load' : 'refresh',
        )
        if (disposed || request !== sequence) return
        applyConfiguration(configured)
      } catch (failure) {
        if (!disposed && request === sequence) {
          if (failure instanceof ApiError && failure.status === 403) accessChanged?.()
          fieldsError.value =
            failure instanceof Error ? failure.message : 'Nu am putut încărca câmpurile.'
        }
      } finally {
        if (!disposed && request === sequence) fieldsLoading.value = false
      }
      return
    }
    typesLoading.value = true
    typesError.value = ''
    try {
      await config.noteTypes(projectId, mode)
      if (disposed) return
      if (!initialized) {
        initialized = true
        await selectType(types.value.find((type) => type.is_default)?.id ?? null)
      }
    } catch (failure) {
      if (!disposed) {
        if (failure instanceof ApiError && failure.status === 403) accessChanged?.()
        typesError.value =
          failure instanceof Error ? failure.message : 'Nu am putut încărca tipurile de note.'
      }
    } finally {
      if (!disposed) typesLoading.value = false
    }
  }
  watch(
    () => {
      const id = typeId.value
      if (id === null || fieldsLoading.value) return
      const associations = config.knownAssociations(projectId, id)
      return {
        associations,
        options: associations?.map((row) =>
          row.field.type === 'select' && !row.field.archived_at
            ? config.knownOptions(projectId, row.field_id)
            : undefined,
        ),
      }
    },
    async (live) => {
      const refresh = ++liveSequence
      const id = typeId.value
      if (id === null || !live || fieldsLoading.value || fieldsError.value) return
      if (!live.associations) {
        applyConfiguration([])
        fieldsError.value =
          'Configurația proiectului nu mai este disponibilă. Reîncarcă formularul.'
        return
      }
      const request = sequence
      try {
        const configured = await configuredFields(id)
        if (!disposed && request === sequence && refresh === liveSequence)
          applyConfiguration(configured)
      } catch (failure) {
        if (!disposed && request === sequence && refresh === liveSequence) {
          if (failure instanceof ApiError && failure.status === 403) accessChanged?.()
          fieldsError.value =
            failure instanceof Error ? failure.message : 'Nu am putut încărca câmpurile.'
        }
      }
    },
  )
  function continueLegacy(): void {
    initialized = true
    acceptedLegacy.value = true
    void selectType(null)
  }
  function entries(): NoteFieldEntry[] {
    if (typeId.value === null) return []
    return fields.value
      .map((field) => ({ field_id: field.field_id, value: values[field.field_id] ?? null }))
      .filter(
        (entry) =>
          !initial ||
          !sameNoteValue(
            fields.value.find((field) => field.field_id === entry.field_id)!,
            entry.value,
            originals.get(entry.field_id) ?? null,
          ),
      )
  }
  function validate(): boolean {
    fieldErrors.value = {}
    if (!ready.value) return false
    for (const field of fields.value) {
      const error = validateNoteField(
        field,
        values[field.field_id] ?? null,
        originals.get(field.field_id) ?? null,
        current.value,
      )
      if (error) fieldErrors.value[field.field_id] = error
    }
    return !Object.keys(fieldErrors.value).length
  }
  function mapErrors(errors: Record<string, string[]>, submitted: NoteFieldEntry[]): void {
    fieldErrors.value = {}
    for (const [path, messages] of Object.entries(errors)) {
      const match = /^values\.(\d+)\.(value|field_id)$/.exec(path)
      const field = match ? submitted[Number(match[1])] : null
      if (field) fieldErrors.value[field.field_id] = messages.join(' ')
    }
  }
  onBeforeUnmount(() => {
    disposed = true
    sequence++
  })
  return {
    types,
    typeId,
    fields,
    current,
    values,
    originals,
    typesLoading,
    fieldsLoading,
    typesError,
    fieldsError,
    fieldErrors,
    selectedType,
    template,
    ready,
    hasValues,
    snapshot,
    selectType,
    loadTypes,
    continueLegacy,
    entries,
    validate,
    mapErrors,
  }
}
