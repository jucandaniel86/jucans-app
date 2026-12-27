<script setup lang="ts">
import { computed, onBeforeUnmount, provide, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'

import AppDrawer from '@/components/app/AppDrawer.vue'
import AppHeader from '@/components/app/AppHeader.vue'
import { useAuthStore } from '@/stores/auth'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'
import NoteEditor from '@/components/notes/NoteEditor.vue'
import { noteEditorKey } from '@/components/notes/noteEditor'
import type { Note } from '@/services/notesApi'

const authStore = useAuthStore()
const shopping = useActiveShoppingListStore()
const editor = ref<{ note?: Note }>()
const revision = ref(0)
function openNote(note?: Note) {
  editor.value = { note }
}
provide(noteEditorKey, { open: openNote, revision })
const route = useRoute()
const shoppingViewportHeight = ref<string>()
const showHeaderShopping = computed(() => shopping.list?.status === 'open')
const drawerOpen = ref(false)
const loggingOut = ref(false)
const updatingAvatar = ref(false)
const avatarError = ref('')
const username = computed(() => authStore.user?.username ?? '')
const avatar = computed(() => authStore.user?.avatar ?? null)

const previousOverflow = document.body.style.overflow
watch(drawerOpen, (open) => {
  document.body.style.overflow = open ? 'hidden' : previousOverflow
})
watch(
  () => route.meta.shoppingDetail,
  (enabled, _, onCleanup) => {
    const viewport = window.visualViewport
    if (!enabled || !viewport) return
    const syncHeight = () => {
      shoppingViewportHeight.value =
        viewport.scale === 1 && viewport.height < window.innerHeight
          ? `${viewport.height}px`
          : undefined
    }
    syncHeight()
    viewport.addEventListener('resize', syncHeight)
    onCleanup(() => {
      viewport.removeEventListener('resize', syncHeight)
      shoppingViewportHeight.value = undefined
    })
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  document.body.style.overflow = previousOverflow
})

async function logout(): Promise<void> {
  loggingOut.value = true

  try {
    await authStore.logout()
    drawerOpen.value = false
  } finally {
    loggingOut.value = false
  }
}

async function updateAvatar(nextAvatar: string): Promise<void> {
  if (nextAvatar === avatar.value || updatingAvatar.value) return

  updatingAvatar.value = true
  avatarError.value = ''

  try {
    await authStore.updateAvatar(nextAvatar)
  } catch {
    avatarError.value = 'Nu am putut salva avatarul. Încearcă din nou.'
  } finally {
    updatingAvatar.value = false
  }
}
</script>

<template>
  <div class="app-layout">
    <div
      class="app-layout__page"
      :class="{ 'app-layout__page--shopping-detail': route.meta.shoppingDetail }"
      :style="{ '--shopping-detail-viewport': shoppingViewportHeight }"
      :inert="drawerOpen ? true : undefined"
      :aria-hidden="drawerOpen"
    >
      <AppHeader
        :username="username"
        :avatar="avatar"
        @open-note="openNote()"
        :show-shopping="showHeaderShopping"
        :shopping-count="shopping.list?.unchecked_items_count ?? 0"
        @open-menu="drawerOpen = true"
      />
      <main
        class="app-layout__content"
        :class="{
          'app-layout__content--shopping-detail': route.meta.shoppingDetail,
        }"
      >
        <RouterView
          :key="
            route.meta.recipeListing ? `${String(route.name)}:${authStore.user?.id}` : undefined
          "
        />
      </main>
    </div>

    <NoteEditor
      v-if="editor"
      :note="editor.note"
      @close="editor = undefined"
      @saved="revision++"
    />

    <AppDrawer
      :open="drawerOpen"
      :username="username"
      :avatar="avatar"
      :logging-out="loggingOut"
      :updating-avatar="updatingAvatar"
      :avatar-error="avatarError"
      @close="drawerOpen = false"
      @logout="logout"
      @update-avatar="updateAvatar"
    />
  </div>
</template>

<style scoped>
.app-layout,
.app-layout__page {
  min-height: 100vh;
  min-height: 100dvh;
}

.app-layout__page {
  background: var(--color-background);
}

.app-layout__content {
  width: min(100%, 640px);
  margin: 0 auto;
  padding: var(--space-6) var(--space-5) max(var(--space-8), env(safe-area-inset-bottom));
}

.app-layout__page--shopping-detail {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: var(--shopping-detail-viewport, 100dvh);
  min-height: 0;
  overflow: hidden;
  background: var(--color-surface);
}

.app-layout__page--shopping-detail > :deep(.app-header) {
  flex-shrink: 0;
  border-bottom-color: #e6eaed;
  background: var(--color-surface);
}

.app-layout__content--shopping-detail {
  display: flex;
  flex: 1;
  min-height: 0;
  padding: var(--space-2) max(var(--space-3), env(safe-area-inset-right, 0px))
    max(var(--space-2), env(safe-area-inset-bottom, 0px))
    max(var(--space-3), env(safe-area-inset-left, 0px));
}

@media (max-height: 500px) {
  .app-layout__content--shopping-detail {
    padding-top: var(--space-1);
    padding-bottom: max(var(--space-1), env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 359px) {
  .app-layout__content:not(.app-layout__content--shopping-detail) {
    padding-right: var(--space-4);
    padding-left: var(--space-4);
  }
}
</style>
