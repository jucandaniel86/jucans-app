import { api } from '@/services/api'
import type { ResourceCollection, ResourceItem } from '@/types/food'

export interface NoteCategory {
  id: number
  title: string
  icon: string | null
  color: string | null
}

export interface NotePayload {
  title: string | null
  content: string
  category_id: number | null
}

export interface Note extends NotePayload {
  id: number
  author_id: number
  author: { id: number; username: string }
  category: NoteCategory | null
  created_at: string
  updated_at: string
}

export const notesApi = {
  list: (signal: AbortSignal) => api.get<ResourceCollection<Note>>('/notes', { signal }),
  categories: () => api.get<ResourceCollection<NoteCategory>>('/note-categories'),
  create: (payload: NotePayload) => api.post<ResourceItem<Note>>('/notes', payload),
  update: (id: number, payload: NotePayload) =>
    api.patch<ResourceItem<Note>>(`/notes/${id}`, payload),
  remove: (id: number) => api.delete<void>(`/notes/${id}`),
}
