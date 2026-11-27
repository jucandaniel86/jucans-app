<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'

import AppDrawer from '@/components/app/AppDrawer.vue'
import AppHeader from '@/components/app/AppHeader.vue'
import { useAuthStore } from '@/stores/auth'
import ShoppingListOverlay from '@/components/shopping/ShoppingListOverlay.vue'
import FloatingShoppingList from '@/components/shopping/FloatingShoppingList.vue'
import { useActiveShoppingListStore } from '@/stores/activeShoppingList'

const authStore = useAuthStore()
const shopping = useActiveShoppingListStore()
const route = useRoute()
const shoppingExpanded = ref(false)
const shoppingHeight = ref(120)
const shoppingOverlayOpen = ref(false)
const shoppingMode = computed(() => route.meta.shoppingList ?? 'header')
const showShopping = computed(
  () => shoppingMode.value === 'floating' && shopping.list !== null && !drawerOpen.value,
)
const showHeaderShopping = computed(() => shoppingMode.value === 'header' && shopping.list !== null)
const drawerOpen = ref(false)
const loggingOut = ref(false)
const updatingAvatar = ref(false)
const avatarError = ref('')
const username = computed(() => authStore.user?.username ?? '')
const avatar = computed(() => authStore.user?.avatar ?? null)

const previousOverflow = document.body.style.overflow
watch([drawerOpen, shoppingExpanded, shoppingOverlayOpen], ([drawer, expanded, overlay]) => {
  document.body.style.overflow = drawer || expanded || overlay ? 'hidden' : previousOverflow
})
watch(
  () => route.fullPath,
  () => {
    shoppingExpanded.value = false
    shoppingOverlayOpen.value = false
  },
)
watch(drawerOpen, () => {
  shoppingExpanded.value = false
  shoppingOverlayOpen.value = false
})
watch(showHeaderShopping, (visible) => {
  if (!visible) shoppingOverlayOpen.value = false
})
onMounted(() => shopping.load())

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
      :inert="drawerOpen || shoppingExpanded || shoppingOverlayOpen ? true : undefined"
      :aria-hidden="drawerOpen || shoppingExpanded || shoppingOverlayOpen"
    >
      <AppHeader
        :username="username"
        :avatar="avatar"
        :show-shopping="showHeaderShopping"
        :shopping-count="shopping.list?.unchecked_items_count ?? 0"
        @open-menu="drawerOpen = true"
        @open-shopping="shoppingOverlayOpen = true"
      />
      <main
        class="app-layout__content"
        :class="{
          'app-layout__content--shopping': showShopping,
          'app-layout__content--shopping-detail': route.meta.shoppingDetail,
        }"
        :style="{ '--shopping-height': `${shoppingHeight}px` }"
      >
        <RouterView
          :key="
            route.meta.recipeListing ? `${String(route.name)}:${authStore.user?.id}` : undefined
          "
        />
      </main>
    </div>

    <FloatingShoppingList
      v-if="showShopping"
      v-model:expanded="shoppingExpanded"
      @occupied-height="shoppingHeight = $event"
    />

    <ShoppingListOverlay
      v-if="shoppingOverlayOpen && showHeaderShopping"
      @close="shoppingOverlayOpen = false"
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

.app-layout__content--shopping {
  padding-bottom: calc(var(--shopping-height) + 32px + env(safe-area-inset-bottom, 0px));
}

.app-layout__page--shopping-detail {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
}

.app-layout__page--shopping-detail > :deep(.app-header) {
  flex-shrink: 0;
}

.app-layout__content--shopping-detail {
  display: flex;
  flex: 1;
  min-height: 0;
  padding-top: var(--space-4);
  padding-bottom: max(var(--space-3), env(safe-area-inset-bottom, 0px));
}

@media (max-height: 500px) {
  .app-layout__content--shopping-detail {
    padding-top: var(--space-1);
    padding-bottom: max(var(--space-1), env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 359px) {
  .app-layout__content {
    padding-right: var(--space-4);
    padding-left: var(--space-4);
  }
}
</style>
