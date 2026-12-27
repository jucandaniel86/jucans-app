import type { InjectionKey, Ref } from 'vue'
import type { Note } from '@/services/notesApi'

export const noteEditorKey: InjectionKey<{
  open: (note?: Note) => void
  revision: Ref<number>
}> = Symbol('noteEditor')
