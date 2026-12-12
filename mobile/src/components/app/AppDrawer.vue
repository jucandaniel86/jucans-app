<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

import HeartIcon from '@/components/icons/HeartIcon.vue'
import AvatarPicker from '@/components/user/AvatarPicker.vue'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { MENU_SECTIONS, type MenuItem } from '@/config/menu'
import { useAuthStore } from '@/stores/auth'
import { useProjectFavoritesStore } from '@/stores/projectFavorites'
import { projectIcon } from '@/utils/projectPresentation'

const props = defineProps<{
  open: boolean
  username: string
  avatar: string | null
  loggingOut: boolean
  updatingAvatar: boolean
  avatarError: string
}>()

const emit = defineEmits<{
  close: []
  logout: []
  updateAvatar: [avatar: string]
}>()

const closeButton = ref<HTMLButtonElement | null>(null)
const pickerOpen = ref(false)
const authStore = useAuthStore()
const favorites = useProjectFavoritesStore()

const visibleSections = computed(() =>
  MENU_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.restricted || authStore.user?.is_admin),
  })).filter((section) => section.items.length > 0),
)

function canAccessMenuItem(item: MenuItem): boolean {
  return Boolean(item.routeName && !item.soon && (!item.restricted || authStore.user?.is_admin))
}

function handleKeydown(event: KeyboardEvent): void {
  if (pickerOpen.value && event.key === 'Escape') {
    pickerOpen.value = false
  } else if (props.open && event.key === 'Escape') {
    emit('close')
  }
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      await nextTick()
      closeButton.value?.focus()
    } else {
      pickerOpen.value = false
    }
  },
)

onMounted(() => document.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', handleKeydown))
</script>

<template>
  <Transition name="drawer-backdrop">
    <button
      v-if="open"
      class="drawer-backdrop"
      type="button"
      aria-label="Închide meniul"
      @click="$emit('close')"
    />
  </Transition>

  <aside
    class="app-drawer"
    :class="{ 'app-drawer--open': open }"
    :aria-hidden="!open"
    :inert="open ? undefined : true"
    aria-label="Navigare principală"
  >
    <header class="app-drawer__header">
      <div class="app-drawer__brand">Jucans<span>.</span></div>
      <button
        ref="closeButton"
        class="app-drawer__close"
        type="button"
        aria-label="Închide meniul"
        @click="$emit('close')"
      >
        <span aria-hidden="true">×</span>
      </button>
    </header>

    <nav class="app-drawer__nav" aria-label="Secțiuni">
      <template v-for="section in visibleSections" :key="section.id">
        <component
          :is="section.label ? 'details' : 'div'"
          :class="{ 'app-drawer__section': section.label }"
        >
          <summary v-if="section.label" class="app-drawer__label">{{ section.label }}</summary>

          <template v-for="item in section.items" :key="item.id">
            <RouterLink
              v-if="item.routeName && canAccessMenuItem(item)"
              class="drawer-link"
              :to="{ name: item.routeName }"
              @click="$emit('close')"
            >
              <HeartIcon
                v-if="item.icon === 'heart'"
                class="drawer-link__heart"
                aria-hidden="true"
              />
              <svg
                v-else-if="item.icon === 'wallet'"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M20 9V6H6a3 3 0 0 0 0 6h15v7H6a3 3 0 0 1-3-3V9m18 3h-5v4h5" />
              </svg>
              <span v-else class="drawer-link__mark" :class="item.markerClass" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </RouterLink>

            <button v-else-if="!item.hideWhenRestricted" class="drawer-link" type="button" disabled>
              <span class="drawer-link__mark" :class="item.markerClass" aria-hidden="true" />
              <span>{{ item.label }}</span>
              <span v-if="item.soon" class="drawer-link__soon">Curând</span>
            </button>
          </template>
        </component>

        <details
          v-if="section.id === 'main' && favorites.projects.length"
          class="app-drawer__section"
          open
        >
          <summary class="app-drawer__label">Proiecte favorite</summary>
          <RouterLink
            v-for="project in favorites.projects"
            :key="project.id"
            class="drawer-link"
            :to="{ name: 'project-detail', params: { id: project.id } }"
            @click="$emit('close')"
          >
            <span class="drawer-link__project-icon" aria-hidden="true">{{
              projectIcon(project.icon)
            }}</span>
            <span>{{ project.name }}</span>
          </RouterLink>
        </details>
      </template>
    </nav>

    <footer class="app-drawer__footer">
      <button class="app-drawer__user" type="button" @click="pickerOpen = true">
        <UserAvatar :avatar="avatar" :username="username" size="medium" />
        <span class="app-drawer__username">{{ username }}</span>
        <span class="app-drawer__user-action" aria-hidden="true">›</span>
      </button>
      <button
        class="app-drawer__logout"
        type="button"
        :disabled="loggingOut"
        @click="$emit('logout')"
      >
        {{ loggingOut ? 'Se iese…' : 'Logout' }}
      </button>
    </footer>

    <AvatarPicker
      v-if="pickerOpen"
      :selected="avatar"
      :saving="updatingAvatar"
      :error="avatarError"
      @close="pickerOpen = false"
      @select="$emit('updateAvatar', $event)"
    />
  </aside>
</template>

<style scoped>
.drawer-backdrop {
  position: fixed;
  z-index: 40;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: var(--color-overlay);
  cursor: default;
}

.drawer-backdrop-enter-active,
.drawer-backdrop-leave-active {
  transition: opacity var(--transition-base);
}

.drawer-backdrop-enter-from,
.drawer-backdrop-leave-to {
  opacity: 0;
}

.app-drawer {
  position: fixed;
  z-index: 50;
  inset: 0 auto 0 0;
  display: flex;
  width: min(86vw, 340px);
  padding: max(var(--space-4), env(safe-area-inset-top)) var(--space-4)
    max(var(--space-4), env(safe-area-inset-bottom));
  flex-direction: column;
  border-right: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow: var(--shadow-md);
  transform: translateX(-100%);
  visibility: hidden;
  transition:
    transform var(--transition-base),
    visibility 0s linear 240ms;
}

.app-drawer--open {
  transform: translateX(0);
  visibility: visible;
  transition:
    transform var(--transition-base),
    visibility 0s;
}

.app-drawer__header {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  margin-bottom: var(--space-1);
  padding: 0 var(--space-1) 0 var(--space-3);
}

.app-drawer__brand {
  font-size: 1.5rem;
  font-weight: 850;
}

.app-drawer__brand span {
  color: var(--color-pink);
}

.app-drawer__close {
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: var(--color-text-muted);
  font-size: 1.9rem;
  line-height: 1;
  background: var(--color-surface-soft);
  cursor: pointer;
}

.app-drawer__nav {
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.app-drawer__section {
  border-top: 1px solid var(--color-border);
}

.app-drawer__label {
  display: flex;
  min-height: 44px;
  align-items: center;
  justify-content: space-between;
  padding-inline: var(--space-3);
  color: var(--color-text-muted);
  font-size: 0.875rem;
  font-weight: 750;
  list-style: none;
  cursor: pointer;
}

.app-drawer__label::-webkit-details-marker {
  display: none;
}

.app-drawer__label::after {
  width: 7px;
  height: 7px;
  margin-inline-end: 3px;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  content: '';
  transform: rotate(-45deg);
}

.app-drawer__section[open] > .app-drawer__label::after {
  transform: rotate(45deg);
}

.drawer-link {
  display: grid;
  width: 100%;
  min-height: 44px;
  padding: var(--space-1) var(--space-3);
  border: 0;
  border-radius: var(--radius-sm);
  grid-template-columns: 18px minmax(0, 1fr) auto;
  align-items: center;
  column-gap: var(--space-2);
  color: var(--color-text);
  font-size: 0.9375rem;
  font-weight: 700;
  overflow-wrap: anywhere;
  text-align: left;
  text-decoration: none;
  background: transparent;
  cursor: pointer;
  transition:
    transform var(--transition-fast),
    background-color var(--transition-fast);
}

.drawer-link.router-link-exact-active {
  color: var(--color-primary-strong);
  background: var(--color-primary-soft);
}

.drawer-link:disabled {
  color: var(--color-text-muted);
  cursor: not-allowed;
}

.drawer-link:not(:disabled):active {
  transform: scale(0.98);
}

.drawer-link__mark,
.drawer-link__heart,
.drawer-link__project-icon {
  justify-self: center;
}

.drawer-link__project-icon {
  font-size: 1rem;
  line-height: 1;
}

.drawer-link__mark {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.drawer-link__heart {
  width: 16px;
  height: 16px;
  fill: var(--color-pink);
}

.drawer-link__mark--turquoise {
  background: var(--color-primary);
}

.drawer-link__mark--pink {
  background: var(--color-pink);
}

.drawer-link__mark--yellow {
  background: var(--color-yellow);
}

.drawer-link__soon {
  padding: 4px 8px;
  border-radius: var(--radius-pill);
  color: var(--color-text-muted);
  font-size: 0.67rem;
  font-weight: 750;
  background: #f2f1ee;
}

.app-drawer__footer {
  display: grid;
  flex-shrink: 0;
  padding: var(--space-4) var(--space-2) 0;
  border-top: 1px solid var(--color-border);
  gap: var(--space-3);
}

.app-drawer__user {
  display: flex;
  width: 100%;
  min-height: 52px;
  min-width: 0;
  align-items: center;
  padding: var(--space-1);
  border: 0;
  border-radius: 8px;
  gap: var(--space-3);
  color: var(--color-text);
  text-align: left;
  background: transparent;
  cursor: pointer;
}

.app-drawer__username {
  overflow: hidden;
  font-weight: 750;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-drawer__user-action {
  margin-left: auto;
  color: var(--color-text-muted);
  font-size: 1.5rem;
}

.app-drawer__logout {
  min-height: 44px;
  padding: 0 var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  color: var(--color-error);
  font-weight: 750;
  background: var(--color-surface);
  cursor: pointer;
}

.app-drawer__logout:disabled {
  opacity: 0.55;
  cursor: wait;
}
</style>
