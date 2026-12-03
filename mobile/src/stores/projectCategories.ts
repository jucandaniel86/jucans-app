import { defineStore } from 'pinia'
import { projectsApi } from '@/services/projectsApi'
import { useSessionCatalog } from '@/stores/sessionCatalog'
import type { ProjectCategory } from '@/types/projects'

export const useProjectCategoriesStore = defineStore('project-categories', () =>
  useSessionCatalog<ProjectCategory[]>(
    () => [],
    async () => (await projectsApi.categories()).data,
  ),
)
