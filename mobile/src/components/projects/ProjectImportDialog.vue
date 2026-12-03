<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId } from 'vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppSelect from '@/components/ui/AppSelect.vue'
import AppTextarea from '@/components/ui/AppTextarea.vue'
import { ApiError } from '@/services/api'
import { projectTasksApi } from '@/services/projectTasksApi'
import { projectsApi, type ProjectImportPreview } from '@/services/projectsApi'
import { useNotificationStore } from '@/stores/notifications'
import { useProjectCategoriesStore } from '@/stores/projectCategories'
import type { Project } from '@/types/projects'
import type { TaskImportPreview, TaskImportPreviewItem } from '@/types/projectTasks'
import {
  projectError,
  projectExecutionLabels,
  projectIcons,
  projectProgressLabels,
} from '@/utils/projectPresentation'
import { displayDate, executionRequestId, scheduleLabel } from '@/utils/projectTasks'

const props = defineProps<{ destination?: Pick<Project, 'id' | 'name'> }>()
const emit = defineEmits<{
  imported: [project: Project]
  tasksImported: []
  busy: [value: boolean]
}>()
const notifications = useNotificationStore()
const titleId = useId()
const dialog = ref<HTMLDialogElement | null>(null)
const text = ref('')
const editingJson = ref(true)
const preview = shallowRef<ProjectImportPreview | TaskImportPreview | null>(null)
const projectPreview = computed(() =>
  preview.value && 'settings' in preview.value ? preview.value : null,
)
const taskPreview = computed(() =>
  preview.value && 'destination' in preview.value ? preview.value : null,
)
const destinationName = computed(
  () => taskPreview.value?.destination.name ?? props.destination?.name,
)
const importLabel = computed(() => {
  if (uncertain.value) return 'Reîncearcă confirmarea'
  if (!taskPreview.value) return 'Importă proiectul'
  const count = taskPreview.value.tasks.length
  return count === 1 ? 'Importă 1 task' : `Importă ${count} taskuri`
})
const importDocument = shallowRef<unknown>(null)
const category = ref('')
const icon = ref('folder')
const categories = useProjectCategoriesStore()
const categoryOptions = computed(() => [
  { value: '', label: 'Alege…' },
  ...categories.data.map(({ id, name }) => ({ value: String(id), label: name })),
])
const errors = ref<Record<string, string[]>>({})
const message = ref('')
const categoryError = ref('')
const categoryAvailable = computed(() => categories.data.some(({ id }) => String(id) === category.value))
const categoriesLoading = computed(() => categories.status === 'loading')
const previewing = ref(false)
const saving = ref(false)
const busy = computed(() => previewing.value || saving.value)
const uncertain = ref(false)
const confirmationKey = ref<string | null>(null)

function open(): void {
  dialog.value?.showModal()
}
defineExpose({ open })

function close(): void {
  if (!saving.value) dialog.value?.close()
}

function clearErrors(): void {
  message.value = ''
  errors.value = {}
}

function edit(value: string): void {
  text.value = value
  editingJson.value = true
  preview.value = null
  importDocument.value = null
  confirmationKey.value = null
  clearErrors()
}

async function showJsonEditor(): Promise<void> {
  editingJson.value = true
  await nextTick()
  dialog.value?.querySelector('textarea')?.focus()
}

function selectCategory(value: string): void {
  if (value === category.value) return
  category.value = value
  confirmationKey.value = null
  delete errors.value.category_id
}

function selectIcon(value: string): void {
  if (value === icon.value) return
  icon.value = value
  confirmationKey.value = null
  delete errors.value.icon
}

async function loadCategories(retry = false): Promise<void> {
  categoryError.value = ''
  if (retry && categories.status === 'ready' && !categories.data.length) categories.invalidate()
  try {
    await (retry ? categories.retry() : categories.load())
    if (!categories.data.some(({ id }) => String(id) === category.value)) selectCategory('')
    if (!categories.data.length) categoryError.value = 'Nu sunt categorii disponibile.'
  } catch (failure) {
    categoryError.value = projectError(failure, 'Nu am putut încărca categoriile.')
  }
}

function report(failure: unknown, fallback: string): void {
  if (failure instanceof ApiError && failure.status === 422 && Object.keys(failure.errors).length) {
    errors.value = failure.errors
    if (Object.keys(failure.errors).some((field) => !['category_id', 'icon'].includes(field))) {
      editingJson.value = true
    }
  } else if (failure instanceof ApiError && [409, 410].includes(failure.status)) {
    message.value = failure.message
  } else {
    message.value = projectError(failure, fallback)
  }
}

function errorField(field: string): string {
  const match = /^tasks\.(\d+)(?:\.(.+))?$/.exec(field)
  if (!match) return field
  return `Taskul ${Number(match[1]) + 1}${match[2] ? ` · ${match[2]}` : ''}`
}

function taskTiming(task: TaskImportPreviewItem): string[] {
  const details: string[] = []
  if (task.scheduled_date)
    details.push(`Programat: ${displayDate(task.scheduled_date, task.scheduled_time)}`)
  if (task.due_date) details.push(`Termen: ${displayDate(task.due_date, task.due_time)}`)
  if (task.schedule) {
    const rule = task.schedule
    const start = rule.start_date ? ` · de la ${displayDate(rule.start_date)}` : ''
    const end = rule.end_date ? ` · până la ${displayDate(rule.end_date)}` : ''
    details.push(`${scheduleLabel(rule)}${start}${end}`)
  }
  return details
}

async function previewImport(): Promise<void> {
  if (busy.value || uncertain.value) return
  clearErrors()
  try {
    importDocument.value = JSON.parse(text.value) as unknown
  } catch {
    errors.value = { document: ['Lipește un document JSON valid.'] }
    return
  }
  previewing.value = true
  try {
    const response = props.destination
      ? await projectTasksApi.previewImport(props.destination.id, importDocument.value)
      : await projectsApi.previewImport(importDocument.value)
    if (!response.data?.project_name) throw new Error('Import preview is missing a project name.')
    preview.value = response.data
    editingJson.value = false
    if (!props.destination) void loadCategories()
  } catch (failure) {
    report(failure, 'Nu am putut valida importul. Încearcă din nou.')
  } finally {
    previewing.value = false
  }
}

async function confirm(): Promise<void> {
  if (busy.value || !preview.value || (!props.destination && !categoryAvailable.value)) return
  clearErrors()
  confirmationKey.value ??= executionRequestId()
  saving.value = true
  emit('busy', true)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    if (props.destination) {
      const response = await projectTasksApi.confirmImport(
        props.destination.id,
        importDocument.value,
        confirmationKey.value,
        controller.signal,
      )
      const count = response.task_ids?.length
      if (!count) throw new Error('Import response is missing task IDs.')
      notifications.success(
        count === 1 ? 'Taskul a fost importat.' : `Au fost importate ${count} taskuri.`,
      )
      emit('tasksImported')
    } else {
      const response = await projectsApi.confirmImport(
        { document: importDocument.value, category_id: Number(category.value), icon: icon.value },
        confirmationKey.value,
        controller.signal,
      )
      if (!response.data?.id) throw new Error('Import response is missing a project.')
      notifications.success('Proiectul a fost importat.')
      emit('imported', response.data)
    }
    uncertain.value = false
    dialog.value?.close()
    edit('')
    category.value = ''
    icon.value = 'folder'
  } catch (failure) {
    uncertain.value =
      !(failure instanceof ApiError) ||
      failure.status === 0 ||
      failure.status >= 500 ||
      (uncertain.value && ![409, 410, 422].includes(failure.status))
    if (uncertain.value) {
      message.value = 'Rezultatul importului este încă necunoscut. Reîncearcă aceeași confirmare.'
    } else {
      if (failure instanceof ApiError && failure.status === 422) confirmationKey.value = null
      report(
        failure,
        props.destination ? 'Nu am putut importa taskurile.' : 'Nu am putut importa proiectul.',
      )
    }
  } finally {
    clearTimeout(timer)
    saving.value = false
    emit('busy', false)
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="project-import" :aria-labelledby="titleId" @cancel.prevent="close">
      <form class="project-import__form" @submit.prevent="preview ? confirm() : previewImport()">
        <header>
          <h2 :id="titleId">Importă din ChatGPT</h2>
          <button type="button" aria-label="Închide" :disabled="saving" @click="close">×</button>
        </header>
        <p v-if="destinationName" class="project-import__destination">
          Proiect destinație <strong>{{ destinationName }}</strong>
        </p>
        <AppTextarea
          v-show="editingJson"
          :model-value="text"
          label="JSON din ChatGPT"
          :error="errors.document?.[0]"
          :disabled="busy || uncertain"
          @update:model-value="edit"
        />
        <button
          v-if="!editingJson"
          type="button"
          class="project-import__edit"
          :disabled="busy || uncertain"
          @click="showJsonEditor"
        >
          Editează JSON
        </button>
        <p v-if="message" role="alert">{{ message }}</p>
        <ul v-if="Object.keys(errors).length" class="project-import__errors" role="alert">
          <template v-for="(messages, field) in errors" :key="field">
            <li v-if="!['document', 'category_id', 'icon'].includes(field)">
              <code>{{ errorField(field) }}</code> {{ messages.join(' ') }}
            </li>
          </template>
        </ul>

        <template v-if="preview">
          <section
            class="project-import__preview"
            :aria-label="destination ? 'Previzualizare taskuri' : 'Previzualizare proiect'"
          >
            <p v-if="taskPreview && taskPreview.project_name !== destinationName" role="status">
              JSON-ul indică „{{ taskPreview.project_name }}”. Taskurile vor fi adăugate în „{{
                destinationName
              }}”.
            </p>
            <template v-if="projectPreview">
              <h3>{{ projectPreview.project_name }}</h3>
              <p v-if="projectPreview.settings.general.description">
                {{ projectPreview.settings.general.description }}
              </p>
              <p>
                {{ projectProgressLabels[projectPreview.settings.general.progress_type] }} ·
                {{ projectExecutionLabels[projectPreview.settings.general.default_execution_type] }}
              </p>
              <template v-if="projectPreview.settings.default_note">
                <p>
                  <strong>{{ projectPreview.settings.default_note.name }}</strong> · Tip de notă
                  implicit
                </p>
                <ul v-if="projectPreview.settings.default_note.fields.length">
                  <li
                    v-for="(field, index) in projectPreview.settings.default_note.fields"
                    :key="index"
                  >
                    {{ field.name }}<span v-if="field.required"> *</span>
                    <span v-if="field.options">
                      · {{ field.options.map(({ label }) => label).join(', ') }}</span
                    >
                  </li>
                </ul>
              </template>
              <p>{{ preview.tasks.length }} taskuri</p>
            </template>
            <ul v-if="preview.tasks.length">
              <li v-for="(task, index) in preview.tasks" :key="index">
                {{ task.title }} · {{ projectExecutionLabels[task.execution_type] }}
                <p v-for="detail in taskTiming(task)" :key="detail">{{ detail }}</p>
              </li>
            </ul>
          </section>
          <p v-if="!destination && categoriesLoading" role="status">Se încarcă categoriile…</p>
          <div v-if="!destination && categoryError" role="alert">
            <p>{{ categoryError }}</p>
            <AppButton variant="secondary" @click="loadCategories(true)">Reîncarcă categoriile</AppButton>
          </div>
          <div v-if="!destination" class="project-import__selectors">
            <AppSelect
              :model-value="category"
              label="Categorie *"
              :options="categoryOptions"
              :error="errors.category_id?.[0]"
              :disabled="saving || uncertain || categoriesLoading"
              @update:model-value="selectCategory"
            />
            <AppSelect
              :model-value="icon"
              label="Pictogramă"
              :options="projectIcons"
              :error="errors.icon?.[0]"
              :disabled="saving || uncertain"
              @update:model-value="selectIcon"
            />
          </div>
          <AppButton
            type="submit"
            :loading="saving"
            :disabled="!destination && (!categoryAvailable || categoriesLoading)"
          >
            {{ importLabel }}
          </AppButton>
        </template>
        <AppButton v-else type="submit" :loading="previewing" :disabled="!text.trim()">
          Previzualizează
        </AppButton>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.project-import {
  width: min(34rem, calc(100% - 1rem));
  max-width: calc(100% - 1rem);
  max-height: calc(100dvh - 1rem);
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
}

.project-import::backdrop {
  background: rgb(0 0 0 / 45%);
}

.project-import__form {
  display: grid;
  gap: 10px;
  padding: 12px;
}

.project-import header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.project-import header button {
  min-width: 44px;
  min-height: 44px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--color-surface-soft);
  color: inherit;
  font-size: 1.25rem;
  cursor: pointer;
}

.project-import :is(h2, h3, p, ul) {
  margin: 0;
}

.project-import h2 {
  font-size: 1.2rem;
}

.project-import__edit {
  justify-self: start;
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--color-primary-strong);
  background: var(--color-surface-soft);
  font-size: 0.9rem;
  font-weight: 700;
  cursor: pointer;
}

.project-import__edit:disabled {
  opacity: 0.6;
  cursor: default;
}

.project-import__preview {
  display: grid;
  gap: 4px;
  padding: 8px;
  overflow-wrap: anywhere;
  font-size: 0.9rem;
  line-height: 1.25;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
}

.project-import ul {
  padding-inline-start: 1.2rem;
}

.project-import__errors {
  color: var(--color-error);
  overflow-wrap: anywhere;
}

.project-import__selectors {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
</style>
