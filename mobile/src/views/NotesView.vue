<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from 'vue'
import PencilIcon from '@/components/icons/pencilIcon.vue'
import TrashIcon from '@/components/icons/trashIcon.vue'
import NoteIcon from '@/components/notes/NoteIcon.vue'
import { noteEditorKey } from '@/components/notes/noteEditor'
import AppButton from '@/components/ui/AppButton.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppInput from '@/components/ui/AppInput.vue'
import AppSelect from '@/components/ui/AppSelect.vue'
import { notesApi, type Note, type NoteCategory } from '@/services/notesApi'
import { useNotificationStore } from '@/stores/notifications'

const editor = inject(noteEditorKey)!
const notifications = useNotificationStore()
const notes = ref<Note[]>([])
const categories = ref<NoteCategory[]>([])
const search = ref('')
const categoryId = ref('')
const loading = ref(true)
const failed = ref(false)
const date = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'short', timeStyle: 'short' })
const options = computed(() => [
  { value: '', label: 'Toate' },
  { value: 'none', label: 'Fără categorie' },
  ...categories.value.map((category) => ({ value: String(category.id), label: category.title })),
])
const visible = computed(() => {
  const query = search.value.trim().toLowerCase()
  return notes.value.filter(
    (note) =>
      (!categoryId.value || categoryId.value === String(note.category_id ?? 'none')) &&
      (!query ||
        note.title?.toLowerCase().includes(query) ||
        note.content.toLowerCase().includes(query)),
  )
})

onMounted(async () => {
  try {
    categories.value = (await notesApi.categories()).data
  } catch (failure) {
    notifications.apiError(failure, 'Nu am putut încărca categoriile.')
  }
})

watch(
  editor.revision,
  async (_, __, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    loading.value = true
    failed.value = false
    try {
      notes.value = (await notesApi.list(controller.signal)).data
    } catch {
      if (!controller.signal.aborted) failed.value = true
    } finally {
      if (!controller.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

async function remove(note: Note) {
  if (
    !(await notifications.confirm({
      title: 'Ștergi nota?',
      message: 'Nota va fi ștearsă pentru toți utilizatorii.',
      confirmText: 'Șterge',
    }))
  )
    return
  try {
    await notesApi.remove(note.id)
    editor.revision.value++
  } catch (failure) {
    notifications.apiError(failure, 'Nu am putut șterge nota.')
  }
}
</script>

<template>
  <section class="notes">
    <header>
      <h1>Notes</h1>
      <AppButton @click="editor.open()">Notă nouă</AppButton>
    </header>
    <div class="filters">
      <AppInput v-model="search" label="Caută" placeholder="Titlu sau conținut" />
      <AppSelect v-model="categoryId" label="Categorie" :options="options" />
    </div>
    <p v-if="failed" role="alert">
      Nu am putut încărca notele.
      <button type="button" @click="editor.revision.value++">Reîncearcă</button>
    </p>
    <p v-else-if="loading" role="status">Se încarcă…</p>
    <p v-else-if="!visible.length" role="status">
      {{ notes.length ? 'Nicio notă nu corespunde filtrelor.' : 'Nu există încă note.' }}
    </p>
    <template v-else>
      <AppCard v-for="note in visible" :key="note.id" class="note">
        <div class="category">
          <NoteIcon :category="note.category" />
          {{ note.category?.title ?? 'Fără categorie' }}
        </div>
        <div>
          <h2 v-if="note.title?.trim()">{{ note.title }}</h2>
          <small
            >{{ note.author.username }} ·
            <time :datetime="note.created_at">{{
              date.format(new Date(note.created_at))
            }}</time></small
          >
          <p>{{ note.content }}</p>
        </div>
        <div class="actions">
          <button type="button" aria-label="Editează nota" @click="editor.open(note)">
            <PencilIcon />
          </button>
          <button type="button" aria-label="Șterge nota" @click="remove(note)">
            <TrashIcon />
          </button>
        </div>
      </AppCard>
    </template>
  </section>
</template>

<style scoped>
.notes {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-3);
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
h1,
h2,
p {
  margin: 0;
}
h1 {
  font-size: 1.3rem;
}
header .app-button {
  min-height: 44px;
  padding: 0 var(--space-4);
}
.filters {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  align-items: end;
  gap: var(--space-2);
}
.filters > *,
.filters :deep(.app-select__wrap) {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.filters :deep(input),
.filters :deep(select) {
  min-width: 0;
  min-height: 44px;
  font-size: 16px;
}
.note {
  display: grid;
  grid-template-columns: clamp(52px, 16%, 84px) minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--space-2);
  padding: 12px 6px 12px 10px;
  overflow-wrap: anywhere;
}
.category {
  display: grid;
  justify-items: center;
  gap: 4px;
  text-align: center;
  font-size: 0.75rem;
}
h2 {
  font-size: 1rem;
}
small,
.category,
.actions button {
  color: var(--color-text-muted);
}
.note p {
  margin-top: 6px;
  white-space: pre-wrap;
  line-height: 1.5;
}
.actions {
  display: flex;
  margin-top: -6px;
}
.actions button {
  display: grid;
  place-items: center;
  width: 44px;
}
button:not(.app-button) {
  min-height: 44px;
  border: none;
  background: transparent;
  cursor: pointer;
}
.actions button:last-child {
  color: var(--color-error);
}
@media (max-width: 520px) {
  .actions {
    flex-direction: column;
  }
}
</style>
