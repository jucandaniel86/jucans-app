import { defineStore } from 'pinia'
import { shallowReactive, watch } from 'vue'
import { ApiError } from '@/services/api'
import { projectNoteConfigurationApi as notes } from '@/services/projectNoteConfigurationApi'
import { projectChartDefinitionsApi as charts } from '@/services/projectChartDefinitionsApi'
import { projectsApi } from '@/services/projectsApi'
import { useAuthStore } from '@/stores/auth'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { ResourceCollection, ResourceItem } from '@/types/food'
import type {
  ProjectCustomField,
  ProjectCustomFieldOption,
  ProjectNoteType,
  ProjectNoteTypeField,
} from '@/types/projectNoteConfiguration'
import type { ProjectChartDefinition } from '@/types/projectChartDefinitions'
import type { ProgressNote } from '@/types/projectProgress'

type Entry<T> = ReturnType<typeof useSessionCatalog<T[]>>
type ReadMode = 'load' | 'retry' | 'refresh'

const byId = (a: { id: number }, b: { id: number }) => a.id - b.id
const byOrder = (a: { sort_order: number; id: number }, b: { sort_order: number; id: number }) =>
  a.sort_order - b.sort_order || byId(a, b)
const byPriority = (a: ProjectChartDefinition, b: ProjectChartDefinition) =>
  a.priority - b.priority || byId(a, b)

function upsert<T extends { id: number }>(
  rows: T[],
  row: T,
  order: (a: T, b: T) => number = byId,
  key: (item: T) => number = (item) => item.id,
): T[] {
  return [...rows.filter((item) => key(item) !== key(row)), row].sort(order)
}

export const useProjectConfigurationStore = defineStore('project-configuration', () => {
  const auth = useAuthStore()

  function entry<T>(read: () => Promise<ResourceCollection<T>>): Entry<T> {
    return useSessionCatalog(
      () => [],
      async () => (await read()).data,
      auth,
    )
  }

  function makeProject(id: number) {
    return {
      types: entry(() => notes.noteTypes(id)),
      fields: entry(() => notes.fields(id)),
      charts: entry(() => charts.list(id)),
      associations: shallowReactive(new Map<number, Entry<ProjectNoteTypeField>>()),
      options: shallowReactive(new Map<number, Entry<ProjectCustomFieldOption>>()),
      accessCheck: undefined as Promise<void> | undefined,
    }
  }
  const projects = shallowReactive(new Map<number, ReturnType<typeof makeProject>>())

  function project(id: number) {
    const existing = projects.get(id)
    if (existing) return existing
    const created = makeProject(id)
    projects.set(id, created)
    return created
  }

  function keyed<T>(
    entries: Map<number, Entry<T>>,
    id: number,
    read: () => Promise<ResourceCollection<T>>,
  ): Entry<T> {
    const existing = entries.get(id)
    if (existing) return existing
    const created = entry(read)
    entries.set(id, created)
    return created
  }

  function evict(id: number): void {
    const cached = projects.get(id)
    if (!cached) return
    projects.delete(id)
    cached.types.invalidate()
    cached.fields.invalidate()
    cached.charts.invalidate()
    for (const item of cached.associations.values()) item.invalidate()
    for (const item of cached.options.values()) item.invalidate()
  }

  watch(
    [() => auth.sessionRevision, () => auth.user?.id],
    () => {
      for (const id of projects.keys()) evict(id)
    },
    { flush: 'sync' },
  )

  function denied(error: unknown, root: boolean): boolean {
    return error instanceof ApiError && (error.status === 403 || (root && error.status === 404))
  }

  async function checkProjectAccess<T>(id: number, read: () => Promise<T>): Promise<T> {
    const cached = projects.get(id)
    const revision = auth.sessionRevision
    const user = auth.user?.id
    try {
      const result = await read()
      if (revision !== auth.sessionRevision || user !== auth.user?.id)
        throw new Error('Sesiunea s-a schimbat.')
      return result
    } catch (error) {
      if (
        revision === auth.sessionRevision &&
        user === auth.user?.id &&
        (!cached || projects.get(id) === cached) &&
        denied(error, true)
      )
        evict(id)
      throw error
    }
  }

  async function read<T>(
    id: number,
    catalog: Entry<T>,
    mode: ReadMode,
    root = true,
  ): Promise<ResourceCollection<T>> {
    const cached = projects.get(id)
    if (mode === 'refresh') catalog.invalidate({ waitForPending: true, preserveData: true })
    try {
      await (mode === 'load' ? catalog.load() : catalog.retry())
      // An invalidation during the read can require one more shared load.
      while (
        projects.get(id) === cached &&
        auth.user &&
        (catalog.status.value === 'idle' || catalog.status.value === 'loading')
      )
        await catalog.load()
      if (projects.get(id) !== cached)
        throw new Error('Accesul la configurația proiectului s-a schimbat.')
      return { data: catalog.data.value }
    } catch (error) {
      if (projects.get(id) === cached && denied(error, root)) evict(id)
      else if (error instanceof ApiError && error.status === 404) catalog.update(() => [])
      throw error
    }
  }

  async function write<T>(
    id: number,
    request: () => Promise<T>,
    apply: (cached: ReturnType<typeof makeProject>, result: T) => void,
  ): Promise<T> {
    const cached = project(id)
    try {
      const result = await request()
      if (projects.get(id) === cached) apply(cached, result)
      else throw new Error('Accesul la configurația proiectului s-a schimbat.')
      return result
    } catch (error) {
      if (projects.get(id) === cached && denied(error, true)) {
        // Losing write permission on an inactive or shared project can leave read access intact.
        cached.accessCheck ??= checkProjectAccess(id, () => projectsApi.get(id))
          .then(
            () => {},
            () => {},
          )
          .finally(() => {
            cached.accessCheck = undefined
          })
        await cached.accessCheck
      }
      throw error
    }
  }

  function saveType(id: number, request: () => Promise<ResourceItem<ProjectNoteType>>) {
    return write(id, request, (cached, { data: type }) => {
      cached.types.update((rows) =>
        upsert(
          type.is_default
            ? rows.map((row) =>
                row.is_default && row.id !== type.id ? { ...row, is_default: false } : row,
              )
            : rows,
          type,
        ),
      )
    })
  }

  function replaceField(cached: ReturnType<typeof makeProject>, field: ProjectCustomField): void {
    cached.fields.update((rows) => upsert(rows, field))
    for (const item of cached.associations.values())
      item.update((rows) =>
        rows.map((row) => (row.field_id === field.id ? { ...row, field } : row)),
      )
    cached.charts.update((rows) =>
      rows.map((chart) => {
        if (
          !chart.fields.some(({ id }) => id === field.id) &&
          chart.pie_value_field_id !== field.id
        )
          return chart
        const { id, name, type, unit, aggregation, archived_at } = field
        return {
          ...chart,
          fields: chart.fields.map((row) =>
            row.id === id
              ? { id, name, type, unit, aggregation, archived: archived_at !== null }
              : row,
          ),
          ...(chart.pie_value_field_id === id ? { pie_value_field: { id, name, type, unit } } : {}),
        }
      }),
    )
    if (field.type !== 'select') cached.options.get(field.id)?.invalidate()
  }

  function saveField(
    id: number,
    request: () => Promise<ResourceItem<ProjectCustomField>>,
    created = false,
  ) {
    return write(id, request, (cached, { data }) => {
      replaceField(cached, data)
      if (created && data.type === 'select')
        keyed(cached.options, data.id, () => notes.options(id, data.id)).replace([])
    })
  }

  function saveAssociation(
    id: number,
    type: number,
    request: () => Promise<ResourceItem<ProjectNoteTypeField>>,
    createdField = false,
  ) {
    return write(id, request, (cached, { data }) => {
      if (createdField) replaceField(cached, data.field)
      cached.associations
        .get(type)
        ?.update((rows) => upsert(rows, data, byOrder, (row) => row.field_id))
    })
  }

  function saveOption(
    id: number,
    field: number,
    request: () => Promise<ResourceItem<ProjectCustomFieldOption>>,
  ) {
    return write(id, request, (cached, { data }) => {
      cached.options.get(field)?.update((rows) => upsert(rows, data, byOrder))
    })
  }

  function saveChart(id: number, request: () => Promise<ResourceItem<ProjectChartDefinition>>) {
    return write(id, request, (cached, { data }) => {
      cached.charts.update((rows) => upsert(rows, data, byPriority))
    })
  }

  function refreshFieldLocks(id: number, affected: (field: ProjectCustomField) => boolean): void {
    const cached = projects.get(id)
    if (!cached) return
    function refreshLocks<T>(catalog: Entry<T>, definition: (row: T) => ProjectCustomField): void {
      // The write confirms a value exists but does not return the lock timestamp.
      if (
        catalog.status.value === 'loading' ||
        catalog.data.value.some((row) => {
          const field = definition(row)
          return affected(field) && field.first_value_at == null
        })
      )
        catalog.invalidate({ preserveData: true, waitForPending: true })
    }
    refreshLocks(cached.fields, (field) => field)
    for (const item of cached.associations.values()) refreshLocks(item, (row) => row.field)
  }

  function noteValuesSaved(id: number, values: NonNullable<ProgressNote['values']>): void {
    const ids = new Set(values.filter(({ value }) => value != null).map(({ field_id }) => field_id))
    if (ids.size) refreshFieldLocks(id, (field) => ids.has(field.id))
  }

  function expenseSaved(id: number): void {
    // The response confirms the note, without identifying the fields the server selected.
    refreshFieldLocks(id, (field) => field.type === 'number' || field.type === 'select')
  }

  function noteConfigurationChanged(id: number, type: number): void {
    const cached = projects.get(id)
    if (!cached) return
    const settings = { preserveData: true, waitForPending: true }
    const associations = cached.associations.get(type)
    cached.types.invalidate(settings)
    associations?.invalidate(settings)
    for (const row of associations?.data.value ?? [])
      cached.options.get(row.field_id)?.invalidate(settings)
  }

  return {
    evict,
    checkProjectAccess,
    noteValuesSaved,
    expenseSaved,
    noteConfigurationChanged,
    knownTypes: (id: number) => projects.get(id)?.types.data.value,
    knownFields: (id: number) => projects.get(id)?.fields.data.value,
    knownCharts: (id: number) => projects.get(id)?.charts.data.value,
    knownAssociations: (id: number, type: number) =>
      projects.get(id)?.associations.get(type)?.data.value,
    knownOptions: (id: number, field: number) => projects.get(id)?.options.get(field)?.data.value,
    noteTypes: (id: number, mode: ReadMode = 'load') => read(id, project(id).types, mode),
    fields: (id: number, mode: ReadMode = 'load') => read(id, project(id).fields, mode),
    charts: (id: number, mode: ReadMode = 'load') => read(id, project(id).charts, mode),
    noteTypeFields: (id: number, type: number, mode: ReadMode = 'load') =>
      read(
        id,
        keyed(project(id).associations, type, () => notes.noteTypeFields(id, type)),
        mode,
        false,
      ),
    options: (id: number, field: number, mode: ReadMode = 'load') =>
      read(
        id,
        keyed(project(id).options, field, () => notes.options(id, field)),
        mode,
        false,
      ),
    createNoteType: (...args: Parameters<typeof notes.createNoteType>) =>
      saveType(args[0], () => notes.createNoteType(...args)),
    updateNoteType: (...args: Parameters<typeof notes.updateNoteType>) =>
      saveType(args[0], () => notes.updateNoteType(...args)),
    setDefaultNoteType: (...args: Parameters<typeof notes.setDefaultNoteType>) =>
      saveType(args[0], () => notes.setDefaultNoteType(...args)),
    archiveNoteType: (...args: Parameters<typeof notes.archiveNoteType>) =>
      saveType(args[0], () => notes.archiveNoteType(...args)),
    restoreNoteType: (...args: Parameters<typeof notes.restoreNoteType>) =>
      saveType(args[0], () => notes.restoreNoteType(...args)),
    createField: (...args: Parameters<typeof notes.createField>) =>
      saveField(args[0], () => notes.createField(...args), true),
    updateField: (...args: Parameters<typeof notes.updateField>) =>
      saveField(args[0], () => notes.updateField(...args)),
    archiveField: (...args: Parameters<typeof notes.archiveField>) =>
      saveField(args[0], () => notes.archiveField(...args)),
    restoreField: (...args: Parameters<typeof notes.restoreField>) =>
      saveField(args[0], () => notes.restoreField(...args)),
    attachField: (...args: Parameters<typeof notes.attachField>) =>
      saveAssociation(args[0], args[1], () => notes.attachField(...args)),
    createAndAttachField: (...args: Parameters<typeof notes.createAndAttachField>) =>
      saveAssociation(args[0], args[1], () => notes.createAndAttachField(...args), true),
    updateNoteTypeField: (...args: Parameters<typeof notes.updateNoteTypeField>) =>
      saveAssociation(args[0], args[1], () => notes.updateNoteTypeField(...args)),
    detachField: (...args: Parameters<typeof notes.detachField>) =>
      write(
        args[0],
        () => notes.detachField(...args),
        (cached) =>
          cached.associations
            .get(args[1])
            ?.update((rows) => rows.filter((row) => row.field_id !== args[2])),
      ),
    reorderNoteTypeFields: (...args: Parameters<typeof notes.reorderNoteTypeFields>) =>
      write(
        args[0],
        () => notes.reorderNoteTypeFields(...args),
        (cached, { data }) =>
          keyed(cached.associations, args[1], () => notes.noteTypeFields(args[0], args[1])).replace(
            data,
          ),
      ),
    createOption: (...args: Parameters<typeof notes.createOption>) =>
      saveOption(args[0], args[1], () => notes.createOption(...args)),
    updateOption: (...args: Parameters<typeof notes.updateOption>) =>
      saveOption(args[0], args[1], () => notes.updateOption(...args)),
    archiveOption: (...args: Parameters<typeof notes.archiveOption>) =>
      saveOption(args[0], args[1], () => notes.archiveOption(...args)),
    restoreOption: (...args: Parameters<typeof notes.restoreOption>) =>
      saveOption(args[0], args[1], () => notes.restoreOption(...args)),
    reorderOptions: (...args: Parameters<typeof notes.reorderOptions>) =>
      write(
        args[0],
        () => notes.reorderOptions(...args),
        (cached, { data }) =>
          keyed(cached.options, args[1], () => notes.options(args[0], args[1])).replace(data),
      ),
    createChart: (...args: Parameters<typeof charts.create>) =>
      saveChart(args[0], () => charts.create(...args)),
    updateChart: (...args: Parameters<typeof charts.update>) =>
      saveChart(args[0], () => charts.update(...args)),
    deleteChart: (...args: Parameters<typeof charts.delete>) =>
      write(
        args[0],
        () => charts.delete(...args),
        (cached) => cached.charts.update((rows) => rows.filter((row) => row.id !== args[1])),
      ),
  }
})
