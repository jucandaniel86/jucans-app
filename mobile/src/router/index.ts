import { createRouter, createWebHistory } from 'vue-router'

import AppLayout from '@/layouts/AppLayout.vue'
import { useAuthStore } from '@/stores/auth'
import HomeView from '@/views/HomeView.vue'
import LoginView from '@/views/LoginView.vue'
import AddRecipeView from '@/views/AddRecipeView.vue'
import AdminAuthorsView from '@/views/AdminAuthorsView.vue'
import AdminIngredientsView from '@/views/AdminIngredientsView.vue'
import AdminRecipeReviewsView from '@/views/AdminRecipeReviewsView.vue'
import RecipeDetailView from '@/views/RecipeDetailView.vue'
import RandomRecipeView from '@/views/RandomRecipeView.vue'
import RecipesView from '@/views/RecipesView.vue'
import MeditationView from '@/views/MeditationView.vue'
import ShoppingListView from '@/views/ShoppingListView.vue'
import ShoppingListsView from '@/views/ShoppingListsView.vue'
//diets
import DietsListsView from '@/views/diets/DietsListView.vue'
import DietsEditView from '@/views/diets/DietsEditView.vue'
import DietDetailView from '@/views/diets/DietDetailView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    recipeListing?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior(to, _from, savedPosition) {
    // Recipes restores its entry's scroll only after its async list has rendered.
    if (to.meta.recipeListing) return false
    if (to.name === 'recipe-detail' || to.name === 'finance-history')
      return savedPosition ?? { top: 0, left: 0 }
    if (!savedPosition && to.name === 'home' && to.hash === '#daily-tasks')
      return {
        el: to.hash,
        top: document.querySelector('.app-header')?.getBoundingClientRect().height ?? 0,
      }
    return savedPosition ?? false
  },
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { guestOnly: true },
    },
    {
      path: '/',
      component: AppLayout,
      meta: { requiresAuth: true },
      children: [
        {
          path: 'notes',
          name: 'notes',
          component: () => import('@/views/NotesView.vue'),
        },
        {
          path: 'projects',
          name: 'projects',
          component: () => import('@/views/projects/ProjectsView.vue'),
        },
        {
          path: 'finance',
          name: 'finance',
          component: () => import('@/views/finance/FinanceView.vue'),
          props: ({ query }) => ({
            initialMonth: typeof query.month === 'string' ? query.month : undefined,
          }),
        },
        {
          path: 'finance/history',
          name: 'finance-history',
          component: () => import('@/views/finance/FinanceHistoryView.vue'),
          props: ({ query }) => ({
            initialMonth: typeof query.month === 'string' ? query.month : undefined,
          }),
        },
        {
          path: 'projects/create',
          name: 'project-create',
          component: () => import('@/views/projects/ProjectFormView.vue'),
        },
        {
          path: 'projects/:id(\\d+)/edit',
          name: 'project-edit',
          component: () => import('@/views/projects/ProjectFormView.vue'),
        },
        {
          path: 'projects/:id(\\d+)',
          name: 'project-detail',
          component: () => import('@/views/projects/ProjectDetailView.vue'),
        },
        {
          path: 'meditation',
          name: 'meditation',
          component: MeditationView,
          meta: { requiresAdmin: true },
        },
        { path: 'shopping-lists', name: 'shopping-lists', component: ShoppingListsView },
        {
          path: 'shopping-lists/history',
          name: 'shopping-history',
          component: ShoppingListsView,
          props: { showHistory: true },
        },
        {
          path: 'diets-lists',
          name: 'diets-lists',
          component: DietsListsView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'diets/:id',
          name: 'diet-detail',
          component: DietDetailView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'diets/:id/edit',
          name: 'diet-edit',
          component: DietsEditView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'shopping-lists/:id',
          name: 'shopping-list-detail',
          component: ShoppingListView,
          meta: { shoppingDetail: true },
        },
        {
          path: 'shopping-list',
          name: 'shopping-list',
          component: ShoppingListView,
          meta: { shoppingDetail: true },
        },
        {
          path: '',
          name: 'home',
          component: HomeView,
        },
        {
          path: 'recipes',
          name: 'recipes',
          component: RecipesView,
          meta: { recipeListing: true },
        },
        {
          path: 'recipes/favorites',
          name: 'recipe-favorites',
          component: RecipesView,
          meta: { recipeListing: true },
        },
        {
          path: 'recipes/create',
          name: 'recipe-create',
          component: AddRecipeView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'recipes/random',
          name: 'recipe-random',
          component: RandomRecipeView,
        },
        {
          path: 'recipes/:id/edit',
          name: 'recipe-edit',
          component: AddRecipeView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'recipes/:id',
          name: 'recipe-detail',
          component: RecipeDetailView,
        },
        {
          path: 'admin/authors',
          name: 'admin-authors',
          component: AdminAuthorsView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'admin/finance',
          name: 'admin-finance',
          component: () => import('@/views/finance/FinanceCatalogAdminView.vue'),
          meta: { requiresAdmin: true },
        },
        {
          path: 'admin/ingredients',
          name: 'admin-ingredients',
          component: AdminIngredientsView,
          meta: { requiresAdmin: true },
        },
        {
          path: 'admin/recipe-reviews',
          name: 'admin-recipe-reviews',
          component: AdminRecipeReviewsView,
          meta: { requiresAdmin: true },
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

router.beforeEach((to) => {
  const authStore = useAuthStore()

  if (!authStore.hasRestoredSession) {
    return true
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return { name: 'login' }
  }

  if (to.meta.guestOnly && authStore.isAuthenticated) {
    return { name: 'home' }
  }

  if (to.meta.requiresAdmin && !authStore.user?.is_admin) {
    return { name: 'home' }
  }

  return true
})

export default router
