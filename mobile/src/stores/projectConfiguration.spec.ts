// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ProjectProgressNoteForm from '@/components/projects/ProjectProgressNoteForm.vue'
import ProgressNoteValuesDisplay from '@/components/projects/ProgressNoteValuesDisplay.vue'
import ProjectEvaluationCard from '@/components/projects/ProjectEvaluationCard.vue'
import { ApiError } from '@/services/api'
import { projectChartDefinitionsApi as charts } from '@/services/projectChartDefinitionsApi'
import { projectNoteConfigurationApi as notes } from '@/services/projectNoteConfigurationApi'
import { projectsApi } from '@/services/projectsApi'
import { useAuthStore } from '@/stores/auth'
import { useProjectConfigurationStore } from '@/stores/projectConfiguration'
import type { ProjectChartDefinition } from '@/types/projectChartDefinitions'
import type {
  ProjectCustomField,
  ProjectCustomFieldOption,
  ProjectNoteType,
  ProjectNoteTypeField,
} from '@/types/projectNoteConfiguration'
import type { Project } from '@/types/projects'
import type { ProgressNote, TaskEvaluation } from '@/types/projectProgress'

const project = { id: 12, name: 'Health', created_by: 1, status: 'active' } as Project
const owner = { id: 1, username: 'Ana', avatar: null, is_admin: false }
const timestamps = { archived_at: null, created_at: null, updated_at: null }
const type: ProjectNoteType = {
  id: 7,
  project_id: 12,
  name: 'Observation',
  template: null,
  description: null,
  is_default: true,
  ...timestamps,
}
const field: ProjectCustomField = {
  id: 3,
  project_id: 12,
  name: 'Position',
  key: 'position',
  type: 'select',
  description: null,
  aggregation: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  first_value_at: null,
  ...timestamps,
}
const option: ProjectCustomFieldOption = {
  id: 25,
  field_id: 3,
  label: 'Rest',
  sort_order: 0,
  ...timestamps,
}
const association: ProjectNoteTypeField = {
  id: 18,
  field_id: 3,
  note_type_id: 7,
  field,
  required: true,
  sort_order: 0,
  activated_at: '2026-11-30T12:00:00Z',
  deactivated_at: null,
}
const chart: ProjectChartDefinition = {
  id: 7,
  project_id: 12,
  title: 'Chart',
  type: 'pie',
  priority: 1,
  active: true,
  total: null,
  y_min: null,
  y_max: null,
  field_ids: [3],
  fields: [
    { id: 3, name: 'Position', type: 'select', unit: null, aggregation: null, archived: false },
  ],
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}
const mounted: Array<{ unmount: () => void }> = []
let pinia: ReturnType<typeof createPinia>
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore().user = owner
  vi.spyOn(notes, 'noteTypes').mockResolvedValue({ data: [type] })
  vi.spyOn(notes, 'fields').mockResolvedValue({ data: [field] })
  vi.spyOn(notes, 'noteTypeFields').mockResolvedValue({ data: [association] })
  vi.spyOn(notes, 'options').mockResolvedValue({ data: [option] })
  vi.spyOn(charts, 'list').mockResolvedValue({ data: [chart] })
})
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('shares three Select option reads across concurrent and reopened editors and updates live labels without losing drafts', async () => {
  const ids = [3, 4, 5]
  vi.mocked(notes.noteTypeFields).mockResolvedValue({
    data: ids.map((id, sort_order) => ({
      ...association,
      id: 18 + sort_order,
      field_id: id,
      sort_order,
      field: { ...field, id },
    })),
  })
  vi.mocked(notes.options).mockImplementation(async (_projectId, field_id) => ({
    data: [{ ...option, field_id, id: 22 + field_id }],
  }))
  const types = deferred<{ data: ProjectNoteType[] }>()
  vi.mocked(notes.noteTypes).mockReturnValueOnce(types.promise)
  function open() {
    const wrapper = mount(ProjectProgressNoteForm, {
      props: { project, initialDate: '2026-11-30' },
      global: { plugins: [pinia], stubs: { ProjectTaskPicker: true } },
    })
    return wrapper
  }
  const first = open()
  const second = open()
  mounted.push(second)
  await flushPromises()
  expect(notes.noteTypes).toHaveBeenCalledExactlyOnceWith(12)
  types.resolve({ data: [type] })
  await flushPromises()
  expect(notes.noteTypeFields).toHaveBeenCalledExactlyOnceWith(12, 7)
  expect(vi.mocked(notes.options).mock.calls).toEqual(ids.map((id) => [12, id]))
  expect(notes.fields).not.toHaveBeenCalled()
  expect(charts.list).not.toHaveBeenCalled()
  expect(second.findAll('[data-custom-field] select')).toHaveLength(3)
  await second.get('[data-custom-field="3"] select').setValue('25')
  vi.spyOn(notes, 'updateOption').mockResolvedValue({ data: { ...option, label: 'At rest' } })
  await useProjectConfigurationStore().updateOption(12, 3, 25, { label: 'At rest' })
  await flushPromises()
  const select = second.get('[data-custom-field="3"] select')
  expect(select.text()).toContain('At rest')
  expect((select.element as HTMLSelectElement).value).toBe('25')
  first.unmount()
  const reopened = open()
  mounted.push(reopened)
  await flushPromises()
  expect(reopened.findAll('[data-custom-field] select')).toHaveLength(3)
  expect(notes.noteTypes).toHaveBeenCalledTimes(1)
  expect(notes.noteTypeFields).toHaveBeenCalledTimes(1)
  expect(notes.options).toHaveBeenCalledTimes(3)
})

it('isolates project and child IDs, reuses empty results and supports controlled retry', async () => {
  const store = useProjectConfigurationStore()
  vi.mocked(notes.options).mockResolvedValueOnce({ data: [] })
  await Promise.all([store.options(12, 3), store.options(12, 3)])
  expect((await store.options(12, 3)).data).toEqual([])
  vi.mocked(notes.options).mockResolvedValueOnce({ data: [{ ...option, label: 'Other project' }] })
  expect((await store.options(24, 3)).data[0]?.label).toBe('Other project')
  vi.mocked(notes.options).mockRejectedValueOnce(new ApiError('Unavailable', 503))
  await expect(store.options(12, 9)).rejects.toMatchObject({ status: 503 })
  await expect(store.options(12, 9)).rejects.toMatchObject({ status: 503 })
  expect(notes.options).toHaveBeenCalledTimes(3)
  await Promise.all([store.options(12, 9, 'retry'), store.options(12, 9, 'retry')])
  expect(notes.options).toHaveBeenCalledTimes(4)
  expect((await store.options(12, 3)).data).toEqual([])
  expect(notes.options).toHaveBeenCalledTimes(4)
})

it('keeps an older GET from undoing confirmed field writes across associations and chart definitions', async () => {
  const store = useProjectConfigurationStore()
  const old = deferred<{ data: ProjectNoteTypeField[] }>()
  vi.mocked(notes.noteTypeFields).mockReturnValueOnce(old.promise)
  const reading = store.noteTypeFields(12, 7)
  const associationTwo = { ...association, note_type_id: 8 }
  vi.mocked(notes.noteTypeFields).mockResolvedValueOnce({ data: [associationTwo] })
  await Promise.all([store.fields(12), store.noteTypeFields(12, 8), store.charts(12)])
  const renamed = { ...field, name: 'New Position', archived_at: '2026-12-01T09:00:00Z' }
  vi.spyOn(notes, 'updateField').mockResolvedValue({ data: renamed })
  await store.updateField(12, 3, { name: renamed.name })
  old.resolve({ data: [association] })
  expect((await reading).data[0]?.field).toEqual(renamed)
  expect(store.knownAssociations(12, 8)?.[0]?.field).toEqual(renamed)
  expect(store.knownCharts(12)?.[0]?.fields[0]).toMatchObject({
    name: renamed.name,
    archived: true,
  })
  expect((await store.fields(12)).data).toEqual([renamed])
  expect(notes.fields).toHaveBeenCalledTimes(1)
  expect(notes.noteTypeFields).toHaveBeenCalledTimes(2)
  expect(charts.list).toHaveBeenCalledTimes(1)
})

it('synchronizes defaults, attachments, reorder operations and chart lifecycle without follow-up GETs', async () => {
  const store = useProjectConfigurationStore()
  await Promise.all([
    store.noteTypes(12),
    store.fields(12),
    store.noteTypeFields(12, 7),
    store.charts(12),
    store.options(12, 3),
  ])
  const alternate = { ...type, id: 9, name: 'Second' }
  vi.spyOn(notes, 'createNoteType').mockResolvedValue({ data: { ...alternate, is_default: false } })
  vi.spyOn(notes, 'setDefaultNoteType').mockResolvedValue({ data: alternate })
  await store.createNoteType(12, { name: alternate.name })
  await store.setDefaultNoteType(12, 9)
  expect(
    store
      .knownTypes(12)
      ?.filter(({ is_default }) => is_default)
      .map(({ id }) => id),
  ).toEqual([9])
  const attached = {
    ...association,
    id: 23,
    field_id: 10,
    required: false,
    sort_order: 1,
    field: { ...field, id: 10, type: 'text' as const },
  }
  vi.spyOn(notes, 'createAndAttachField').mockResolvedValue({ data: attached })
  await store.createAndAttachField(12, 7, { field: { name: 'Text', key: 'text', type: 'text' } })
  expect(store.knownFields(12)?.map(({ id }) => id)).toEqual([3, 10])
  const reordered = [
    { ...attached, sort_order: 0 },
    { ...association, sort_order: 1 },
  ]
  vi.spyOn(notes, 'reorderNoteTypeFields').mockResolvedValue({ data: reordered })
  await store.reorderNoteTypeFields(12, 7, { ids: [10, 3] })
  expect(store.knownAssociations(12, 7)).toEqual(reordered)
  vi.spyOn(notes, 'detachField').mockResolvedValue(undefined)
  await store.detachField(12, 7, 3)
  expect(store.knownAssociations(12, 7)?.map(({ field_id }) => field_id)).toEqual([10])
  const nextOption = { ...option, id: 26, sort_order: 0 }
  vi.spyOn(notes, 'reorderOptions').mockResolvedValue({
    data: [nextOption, { ...option, sort_order: 1 }],
  })
  await store.reorderOptions(12, 3, { ids: [26, 25] })
  expect(store.knownOptions(12, 3)?.map(({ id }) => id)).toEqual([26, 25])
  const chartTwo = { ...chart, id: 16, priority: 0 }
  vi.spyOn(charts, 'create').mockResolvedValue({ data: chartTwo })
  vi.spyOn(charts, 'update').mockResolvedValue({ data: { ...chart, priority: -1 } })
  vi.spyOn(charts, 'delete').mockResolvedValue(undefined)
  await store.createChart(12, chartTwo)
  await store.updateChart(12, chart.id, chart)
  expect(store.knownCharts(12)?.map(({ id }) => id)).toEqual([7, 16])
  await store.deleteChart(12, chart.id)
  expect(store.knownCharts(12)).toEqual([chartTwo])
  for (const read of [
    notes.noteTypes,
    notes.fields,
    notes.noteTypeFields,
    notes.options,
    charts.list,
  ])
    expect(read).toHaveBeenCalledTimes(1)
})

it('revalidates just the field lock projections after a confirmed numeric zero value', async () => {
  const store = useProjectConfigurationStore()
  const numeric = { ...field, type: 'number' as const }
  const other = { ...association, field_id: 4, field: { ...field, id: 4 } }
  vi.mocked(notes.fields).mockResolvedValue({ data: [numeric, other.field] })
  vi.mocked(notes.noteTypeFields).mockImplementation(async (_project, typeId) => ({
    data: [typeId === 7 ? { ...association, field: numeric } : other],
  }))
  const load = () =>
    Promise.all([
      store.fields(12),
      store.noteTypeFields(12, 7),
      store.noteTypeFields(12, 8),
      store.options(12, 4),
      store.charts(12),
      store.noteTypes(12),
    ])
  await load()
  store.noteValuesSaved(12, [{ field_id: 3, value: '0.000000' }])
  vi.mocked(notes.fields).mockResolvedValueOnce({
    data: [{ ...numeric, first_value_at: '2026-12-01' }, other.field],
  })
  await load()
  expect(store.knownFields(12)?.[0]?.first_value_at).toBe('2026-12-01')
  expect(notes.fields).toHaveBeenCalledTimes(2)
  expect(vi.mocked(notes.noteTypeFields).mock.calls).toEqual([
    [12, 7],
    [12, 8],
    [12, 7],
  ])
  expect(notes.options).toHaveBeenCalledTimes(1)
  expect(notes.noteTypes).toHaveBeenCalledTimes(1)
  expect(charts.list).toHaveBeenCalledTimes(1)

  store.expenseSaved(12)
  expect(notes.fields).toHaveBeenCalledTimes(2)
  await Promise.all([store.fields(12), store.options(12, 4), store.noteTypes(12)])
  expect(notes.fields).toHaveBeenCalledTimes(3)
  expect(notes.options).toHaveBeenCalledTimes(1)
  expect(notes.noteTypes).toHaveBeenCalledTimes(1)
})

it('evicts a revoked project while retaining other projects and distinguishes write denial from view denial', async () => {
  const store = useProjectConfigurationStore()
  await Promise.all([store.noteTypes(12), store.fields(12), store.options(12, 3), store.fields(24)])
  vi.spyOn(notes, 'archiveField').mockRejectedValue(new ApiError('Read only', 403))
  const root = vi.spyOn(projectsApi, 'get').mockResolvedValueOnce({ data: project })
  await expect(store.archiveField(12, 3)).rejects.toMatchObject({ status: 403 })
  expect(store.knownFields(12)).toEqual([field])
  root.mockRejectedValueOnce(new ApiError('Revoked', 403))
  await expect(store.archiveField(12, 3)).rejects.toMatchObject({ status: 403 })
  expect(store.knownTypes(12)).toBeUndefined()
  expect(store.knownFields(12)).toBeUndefined()
  expect(store.knownOptions(12, 3)).toBeUndefined()
  expect(store.knownFields(24)).toEqual([field])
})

it('refreshes only the selected configuration after a stale note conflict', async () => {
  const store = useProjectConfigurationStore()
  await Promise.all([
    store.noteTypes(12),
    store.noteTypeFields(12, 7),
    store.noteTypeFields(12, 8),
    store.options(12, 3),
    store.options(12, 9),
    store.fields(12),
  ])
  store.noteConfigurationChanged(12, 7)
  expect(notes.noteTypeFields).toHaveBeenCalledTimes(2)
  await Promise.all([
    store.noteTypes(12),
    store.noteTypeFields(12, 7),
    store.noteTypeFields(12, 8),
    store.options(12, 3),
    store.options(12, 9),
    store.fields(12),
  ])
  expect(notes.noteTypes).toHaveBeenCalledTimes(2)
  expect(vi.mocked(notes.noteTypeFields).mock.calls).toEqual([
    [12, 7],
    [12, 8],
    [12, 7],
  ])
  expect(vi.mocked(notes.options).mock.calls).toEqual([
    [12, 3],
    [12, 9],
    [12, 3],
  ])
  expect(notes.fields).toHaveBeenCalledTimes(1)
})

it('clears both projects on logout or session replacement and ignores late reads', async () => {
  const auth = useAuthStore()
  const store = useProjectConfigurationStore()
  const old = deferred<{ data: ProjectNoteType[] }>()
  vi.mocked(notes.noteTypes).mockReturnValueOnce(old.promise)
  const reading = store.noteTypes(12)
  const obsolete = expect(reading).rejects.toThrow('Accesul')
  await store.charts(24)
  auth.sessionRevision++
  expect(store.knownTypes(12)).toBeUndefined()
  expect(store.knownCharts(24)).toBeUndefined()
  const current = { ...type, name: 'Current' }
  vi.mocked(notes.noteTypes).mockResolvedValueOnce({ data: [current] })
  await store.noteTypes(12)
  old.resolve({ data: [type] })
  await obsolete
  expect(store.knownTypes(12)).toEqual([current])
  await auth.logout()
  expect(store.knownTypes(12)).toBeUndefined()
})

it('keeps historical association periods on their separate request path', async () => {
  vi.mocked(notes.noteTypeFields).mockRestore()
  const history = { ...association, deactivated_at: '2026-12-01T12:00:00Z' }
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(
    async (url) =>
      new Response(
        JSON.stringify({
          data: String(url).endsWith('?history=1') ? [history, association] : [association],
        }),
      ),
  )
  vi.stubGlobal('fetch', fetchMock)
  const store = useProjectConfigurationStore()
  await store.noteTypeFields(12, 7)
  expect((await notes.noteTypeFields(12, 7, true)).data).toEqual([history, association])
  expect((await store.noteTypeFields(12, 7)).data).toEqual([association])
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('renders stored note values and a historical evaluation independently from current configuration', async () => {
  const store = useProjectConfigurationStore()
  await Promise.all([store.noteTypeFields(12, 7), store.options(12, 3)])
  const evaluation: TaskEvaluation = {
    id: 5,
    task_id: 10,
    evaluation_date: '2026-11-30',
    score: 7,
    created_by: 1,
    note_id: 90,
    lock_version: 1,
    is_active: false,
    withdrawn_at: '2026-12-01',
  }
  const note: ProgressNote = {
    id: 90,
    project_id: 12,
    title: 'Observation',
    content: 'Recorded',
    noted_at: '2026-11-30',
    note_type_id: 7,
    created_by: 1,
    updated_by: null,
    deleted_at: null,
    task_ids: [],
    tasks: [],
    evaluations: [evaluation],
    values: [{ field_id: 3, value: 25 }],
    configuration: {
      schema_version: 1,
      note_type: type,
      fields: [
        {
          field_id: 3,
          association_id: 18,
          sort_order: 0,
          required: true,
          definition: field,
          options: [option],
        },
      ],
    },
  }
  const display = mount(ProgressNoteValuesDisplay, { props: { note, expanded: true } })
  const history = mount(ProjectEvaluationCard, {
    props: { project, evaluation, taskTitle: 'Exercise', locked: true },
    global: { plugins: [pinia] },
  })
  mounted.push(display, history)
  vi.spyOn(notes, 'updateField').mockResolvedValue({ data: { ...field, name: 'Current position' } })
  vi.spyOn(notes, 'archiveOption').mockResolvedValue({
    data: { ...option, label: 'Current label', archived_at: '2026-12-01' },
  })
  await store.updateField(12, 3, { name: 'Current position' })
  await store.archiveOption(12, 3, 25)
  await flushPromises()
  expect(display.get('dt').text()).toBe('Position')
  expect(display.get('dd').text()).toBe('Rest')
  expect(history.text()).toContain('7/10')
  expect(store.knownAssociations(12, 7)?.[0]?.field.name).toBe('Current position')
  expect(store.knownOptions(12, 3)?.[0]?.label).toBe('Current label')
})
