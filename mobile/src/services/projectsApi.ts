import { api } from '@/services/api'
import type { ResourceCollection, ResourceItem } from '@/types/food'
import type { TaskImportPreviewItem } from '@/types/projectTasks'
import type {
  Project,
  ProjectCategory,
  ProjectCollaborator,
  ProjectShareableUser,
  ProjectListResponse,
  ProjectPayload,
  ProjectProgressSummary,
  ProjectStatus,
} from '@/types/projects'

export interface ProjectImportPreview {
  project_name: string
  settings: {
    general: Pick<Project, 'progress_type' | 'default_execution_type'> & {
      description?: string | null
      note_template?: string | null
    }
    default_note?: {
      name: string
      fields: { name: string; type: string; required: boolean; options?: { label: string }[] }[]
    }
  }
  tasks: TaskImportPreviewItem[]
}

export const projectsApi = {
  shareableUsers(id: number): Promise<ResourceCollection<ProjectShareableUser>> {
    return api.get(`/projects/${id}/shareable-users`)
  },
  collaborators(id: number): Promise<ResourceCollection<ProjectCollaborator>> {
    return api.get(`/projects/${id}/collaborators`)
  },
  addCollaborator(id: number, userId: number): Promise<ResourceItem<ProjectCollaborator>> {
    return api.post(`/projects/${id}/collaborators`, { user_id: userId, sharing_mode: 'all_tasks' })
  },
  removeCollaborator(id: number, collaboratorId: number): Promise<void> {
    return api.delete(`/projects/${id}/collaborators/${collaboratorId}`)
  },
  categories(): Promise<ResourceCollection<ProjectCategory>> {
    return api.get('/project-categories')
  },
  list(
    status: 'active' | 'inactive',
    page = 1,
    perPage = 30,
    shoppingOnly = false,
    search = '',
  ): Promise<ProjectListResponse> {
    const searchQuery = search ? `&search=${encodeURIComponent(search)}` : ''
    return api.get(
      `/projects?status=${status}&page=${page}&per_page=${perPage}${shoppingOnly ? '&shopping_only=1' : ''}${searchQuery}`,
    )
  },
  favorites(): Promise<ResourceCollection<Project>> {
    return api.get('/projects/favorites')
  },
  setFavorite(id: number, favorite: boolean): Promise<ResourceItem<Project>> {
    const path = `/projects/${id}/favorite`
    return favorite ? api.post(path) : api.delete(path)
  },
  get(id: number): Promise<ResourceItem<Project>> {
    return api.get(`/projects/${id}`)
  },
  create(payload: ProjectPayload): Promise<ResourceItem<Project>> {
    return api.post('/projects', payload)
  },
  previewImport(document: unknown): Promise<ResourceItem<ProjectImportPreview>> {
    return api.post('/projects/import/preview', { document })
  },
  confirmImport(
    payload: { document: unknown; category_id: number; icon: string },
    key: string,
    signal: AbortSignal,
  ): Promise<ResourceItem<Project>> {
    return api.post('/projects/import', payload, { headers: { 'Idempotency-Key': key }, signal })
  },
  update(id: number, payload: ProjectPayload): Promise<ResourceItem<Project>> {
    return api.patch(`/projects/${id}`, payload)
  },
  status(id: number, status: ProjectStatus): Promise<ResourceItem<Project>> {
    return api.patch(`/projects/${id}/status`, { status })
  },
  summary(id: number): Promise<ResourceItem<ProjectProgressSummary>> {
    return api.get(`/projects/${id}/progress/summary`)
  },
}
