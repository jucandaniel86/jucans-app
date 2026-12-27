<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppInput from '@/components/ui/AppInput.vue'
import AppTextarea from '@/components/ui/AppTextarea.vue'
import { notesApi, type Note, type NoteCategory } from '@/services/notesApi'
import { actionErrorMessage } from '@/utils/actionError'
import NoteIcon from './NoteIcon.vue'

const props = defineProps<{ note?: Note }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const dialog = ref<HTMLDialogElement>()
const title = ref(props.note?.title ?? '')
const content = ref(props.note?.content ?? '')
const categoryId = ref(props.note?.category_id ?? null)
const categories = ref<NoteCategory[]>(props.note?.category ? [props.note.category] : [])
const saving = ref(false)
const error = ref('')
const categoryError = ref(false)
const viewport = window.visualViewport

function fitKeyboard() {
  if (!viewport || !dialog.value || viewport.scale !== 1) return
  dialog.value.style.height = viewport.height + 'px'
  dialog.value.style.top = viewport.offsetTop + 'px'
}

onMounted(async () => {
  dialog.value?.showModal()
  fitKeyboard()
  viewport?.addEventListener('resize', fitKeyboard)
  viewport?.addEventListener('scroll', fitKeyboard)
  try {
    categories.value = (await notesApi.categories()).data
  } catch {
    categoryError.value = true
  }
})

onBeforeUnmount(() => {
  viewport?.removeEventListener('resize', fitKeyboard)
  viewport?.removeEventListener('scroll', fitKeyboard)
  dialog.value?.close()
})

function close() {
  if (!saving.value) emit('close')
}

async function save() {
  if (saving.value || !content.value.trim()) return
  saving.value = true
  error.value = ''
  const payload = {
    title: title.value.trim() || null,
    content: content.value,
    category_id: categoryId.value,
  }
  try {
    if (props.note) await notesApi.update(props.note.id, payload)
    else await notesApi.create(payload)
    emit('saved')
    emit('close')
  } catch (failure) {
    error.value = actionErrorMessage(failure, 'Nu am putut salva nota. Încearcă din nou.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog class="note-editor" ref="dialog" aria-labelledby="editor-heading" @cancel.prevent="close">
    <form @submit.prevent="save">
      <header>
        <button type="button" aria-label="Închide" :disabled="saving" @click="close">×</button>
        <h2 id="editor-heading">{{ note ? 'Editează nota' : 'Notă nouă' }}</h2>
        <AppButton type="submit" :disabled="!content.trim()" :loading="saving">Salvează</AppButton>
      </header>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="fields">
        <AppInput v-model="title" label="Titlu (opțional)" :maxlength="255" :disabled="saving" />
        <div v-if="categories.length" class="categories" role="group" aria-label="Categorie">
          <button
            type="button"
            :aria-pressed="categoryId === null"
            :disabled="saving"
            @click="categoryId = null"
          >
            Fără categorie
          </button>
          <button
            v-for="category in categories"
            :key="category.id"
            type="button"
            :aria-pressed="categoryId === category.id"
            :disabled="saving"
            @click="categoryId = category.id"
          >
            <NoteIcon :category="category" />{{ category.title }}
          </button>
        </div>
        <p v-if="categoryError" role="alert">Nu am putut încărca categoriile.</p>
        <AppTextarea v-model="content" label="Conținut (obligatoriu)" :disabled="saving" />
      </div>
    </form>
  </dialog>
</template>

<style scoped>
:global(body:has(dialog.note-editor[open])) {
  overflow: hidden;
}
dialog {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: env(safe-area-inset-top) max(12px, env(safe-area-inset-right))
    max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  border: none;
  background: var(--color-background);
  color: var(--color-text);
}
form,
.fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
form {
  height: 100%;
  max-width: 640px;
  margin: auto;
  padding-top: 4px;
}
.fields {
  flex: 1;
  overflow-y: auto;
  padding: 4px;
}
header,
.categories,
.categories button {
  display: flex;
  align-items: center;
  gap: 6px;
}
h2 {
  margin: 0 auto 0 0;
  font-size: 1rem;
}
button {
  min-height: 44px;
  cursor: pointer;
}
header > button:first-child {
  width: 44px;
  background: transparent;
  border: none;
  font-size: 1.6rem;
  color: inherit;
}
header .app-button {
  padding: 0 12px;
}
.categories {
  flex-wrap: wrap;
}
.categories button {
  padding: 4px 10px;
  color: inherit;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  overflow-wrap: anywhere;
}
.categories button[aria-pressed='true'] {
  border-color: var(--color-primary-strong);
  background: var(--color-primary-soft);
}
.app-textarea {
  flex: 1 0 160px;
  grid-template-rows: auto 1fr;
}
.fields :deep(textarea) {
  height: 100%;
  resize: none;
}
.fields :deep(input) {
  min-height: 44px;
}
p {
  margin: 0;
  color: var(--color-error);
  font-size: 0.88rem;
}
</style>
