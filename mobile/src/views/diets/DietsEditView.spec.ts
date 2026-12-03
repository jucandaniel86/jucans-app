// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { dietsApi } from '@/services/dietsApi'
import { useAuthStore } from '@/stores/auth'
import { useMealTypesStore } from '@/stores/mealTypes'
import { DietStatus } from '@/types/diets'
import DietsEditView from './DietsEditView.vue'
import DietDailyStructure from './partials/DietDailyStructure.view.vue'

vi.mock('@/services/dietsApi', () => ({
  dietsApi: { getDiet: vi.fn(), getDailyStructureConfig: vi.fn(), addDailyStructure: vi.fn() },
}))

const breakfast = { id: 1, name: 'Mic dejun', slug: 'mic-dejun' }
const lunch = { id: 2, name: 'Prânz', slug: 'pranz' }

beforeEach(() => {
  setActivePinia(createPinia())
  useAuthStore().user = { id: 1, username: 'admin', avatar: null, is_admin: true }
  vi.resetAllMocks()
  vi.mocked(dietsApi.getDailyStructureConfig).mockResolvedValue({ data: [breakfast, lunch] })
  vi.mocked(dietsApi.getDiet).mockImplementation(async (id) => ({
    data: {
      id,
      name: `Dieta ${id}`,
      description: null,
      notes: null,
      status: DietStatus.DRAFT,
      thumbnail: null,
      created_at: null,
      updated_at: null,
      sources: [],
      ingredients: [],
      daily_structure: [{ diet_id: id, id: 10 + id, position: 1, structure: lunch }],
    },
  }))
})

it('reuses the shared meal-type catalog across diet edits while keeping assignments per diet', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/diets', name: 'diets-lists', component: { template: '<p>Diete</p>' } },
      { path: '/diets/:id/edit', name: 'diet-edit', component: DietsEditView },
    ],
  })
  await router.push('/diets/1/edit')
  const wrapper = mount(RouterView, {
    global: {
      plugins: [router],
      stubs: {
        DietGeneralInfo: true,
        DietRecipes: true,
        AppModal: { template: '<div><slot /></div>' },
      },
    },
  })
  try {
    await flushPromises()
    const first = wrapper.getComponent(DietDailyStructure)
    expect(first.props('dailyStructureConfig')).toEqual([breakfast, lunch])
    expect(first.props('dailyStructure')[0]?.diet_id).toBe(1)
    expect(first.get('select').text()).toContain('Mic dejun')
    const chosen = { id: 20, diet_id: 1, position: 2, structure: breakfast }
    vi.mocked(dietsApi.addDailyStructure).mockResolvedValueOnce({
      data: [first.props('dailyStructure')[0]!, chosen],
    })
    await first.get('select').setValue('1')
    await first.get('.save-meal-type__btn').trigger('click')
    await flushPromises()
    expect(dietsApi.addDailyStructure).toHaveBeenCalledWith(1, { daily_structure_id: '1' })
    expect(first.findAll('tbody tr')).toHaveLength(2)
    expect(useMealTypesStore().data).toEqual([breakfast, lunch])

    await router.push('/diets/2/edit')
    await flushPromises()
    const second = wrapper.getComponent(DietDailyStructure)
    expect(second.props('dailyStructure')[0]?.diet_id).toBe(2)
    expect(second.findAll('tbody tr')).toHaveLength(1)
    expect(dietsApi.getDiet).toHaveBeenCalledTimes(2)
    expect(dietsApi.getDailyStructureConfig).toHaveBeenCalledTimes(1)
  } finally {
    wrapper.unmount()
  }
})
