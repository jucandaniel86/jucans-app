<script setup lang="ts">
import { RouterLink } from 'vue-router'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { version } from '../../../package.json'

defineProps<{
  username: string
  avatar: string | null
  dailyTasksCount: number
  showShopping?: boolean
  shoppingCount?: number
}>()

defineEmits<{
  openMenu: []
}>()
</script>

<template>
  <header class="app-header">
    <div class="app-header__inner">
      <button
        class="app-header__menu"
        type="button"
        aria-label="Deschide meniul"
        @click="$emit('openMenu')"
      >
        <span />
        <span />
        <span />
      </button>

      <div class="app-header__brand">
        <span class="app-header__brand-name">Jucans<span aria-hidden="true">.</span></span>
        <span class="app-header__version">v{{ version }}</span>
      </div>

      <div class="app-header__actions">
        <RouterLink
          class="app-header__daily-tasks app-header__shortcut"
          :to="{ name: 'home', hash: '#daily-tasks' }"
          :aria-label="`Taskurile zilei: ${dailyTasksCount} de finalizat astăzi`"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m3 6 2 2 4-4M13 6h8m-8 6h8m-8 6h8M4 12h3m-3 6h3" />
          </svg>
          <span
            v-if="dailyTasksCount"
            class="app-header__daily-tasks-count app-header__badge"
            aria-hidden="true"
            >{{ dailyTasksCount }}</span
          >
        </RouterLink>
        <RouterLink
          v-if="showShopping"
          class="app-header__shopping app-header__shortcut"
          :to="{ name: 'shopping-list' }"
          :aria-label="`Deschide lista de cumpărături: ${shoppingCount ?? 0} produse necumpărate`"
        >
          <span aria-hidden="true">🛒</span>
          <span
            v-if="shoppingCount"
            class="app-header__shopping-count app-header__badge"
            aria-hidden="true"
            >{{ shoppingCount }}</span
          >
        </RouterLink>
        <span class="app-header__username">
          <UserAvatar :avatar="avatar" :username="username" size="small" />
          <span class="app-header__username-label">{{ username }}</span>
        </span>
      </div>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  position: sticky;
  z-index: 20;
  top: 0;
  /* Keep the full control row below the status bar, including while sticky. */
  padding-top: env(safe-area-inset-top, 0px);
  border-bottom: 1px solid rgb(230 225 216 / 72%);
  background: rgb(255 248 236 / 92%);
  backdrop-filter: blur(16px);
}

.app-header__inner {
  display: grid;
  width: min(100%, 640px);
  min-height: 62px;
  margin: 0 auto;
  padding: 0 max(var(--space-4), env(safe-area-inset-right, 0px)) 0
    max(var(--space-4), env(safe-area-inset-left, 0px));
  grid-template-columns: 48px minmax(max-content, 1fr) minmax(0, auto);
  align-items: center;
}

.app-header__menu {
  display: grid;
  width: 44px;
  height: 44px;
  place-content: center;
  gap: 5px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  transition:
    transform var(--transition-fast),
    background-color var(--transition-fast);
}

.app-header__menu span {
  width: 21px;
  height: 2.5px;
  border-radius: var(--radius-pill);
  background: var(--color-text);
}

@media (hover: hover) and (pointer: fine) {
  .app-header__menu:hover {
    background: var(--color-primary-soft);
  }
}

.app-header__menu:active {
  transform: scale(0.93);
}

.app-header__brand {
  display: flex;
  align-items: baseline;
  gap: 4px;
  justify-self: start;
  font-size: 1.32rem;
  font-weight: 850;
  letter-spacing: 0;
  white-space: nowrap;
}

.app-header__brand-name span {
  color: var(--color-pink);
}

.app-header__version {
  color: var(--color-text-muted);
  font-size: 10px;
  font-weight: 500;
}

.app-header__actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.app-header__shortcut {
  display: grid;
  place-items: center;
  text-decoration: none;
  position: relative;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  font-size: 1.35rem;
}

.app-header__badge {
  position: absolute;
  top: 0;
  right: 0;
  min-width: 18px;
  padding: 1px 4px;
  border-radius: var(--radius-pill);
  background: var(--color-primary-strong);
  color: white;
  font-size: 0.7rem;
  font-weight: 800;
}

.app-header__username {
  min-width: 0;
  max-width: 110px;
  overflow: hidden;
  color: var(--color-text-muted);
  font-size: 0.88rem;
  font-weight: 700;
  text-align: right;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
}

.app-header__username-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 359px) {
  .app-header__actions {
    gap: var(--space-1);
  }
}
</style>
