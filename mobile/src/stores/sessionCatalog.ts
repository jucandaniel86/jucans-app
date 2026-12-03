import { ref, shallowRef, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'

export function useSessionCatalog<T>(
  empty: () => T,
  read: () => Promise<T>,
  managedSession?: ReturnType<typeof useAuthStore>,
) {
  const auth = managedSession ?? useAuthStore()
  const data = shallowRef(empty())
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const error = shallowRef<unknown>(null)
  let pending: Promise<void> | undefined
  let revision = 0
  let updates: ((previous: T) => T)[] = []

  function invalidate({ preserveData = false, waitForPending = false } = {}): void {
    revision++
    if (!waitForPending) pending = undefined
    updates = []
    if (!preserveData) data.value = empty()
    status.value = 'idle'
    error.value = null
  }

  if (!managedSession)
    watch([() => auth.sessionRevision, () => auth.user?.id], () => invalidate(), { flush: 'sync' })

  function update(apply: (previous: T) => T): void {
    const next = apply(data.value)
    // Replay confirmed writes over a read already in flight.
    if (pending && status.value === 'loading') updates.push(apply)
    data.value = next
  }

  function replace(value: T): void {
    revision++
    updates = []
    data.value = value
    status.value = 'ready'
    error.value = null
  }

  async function mutate<R>(write: () => Promise<R>, apply: (result: R) => void): Promise<R> {
    const session = auth.sessionRevision
    const userId = auth.user?.id
    const result = await write()
    if (session === auth.sessionRevision && userId === auth.user?.id) apply(result)
    return result
  }

  function load(retry = false): Promise<void> {
    if (!auth.user || status.value === 'ready') return Promise.resolve()
    if (pending) {
      if (status.value !== 'idle') return pending
      const session = auth.sessionRevision
      const userId = auth.user.id
      // An invalidated read may finish, but only its replacement can publish.
      return pending.then(() => {
        if (session === auth.sessionRevision && userId === auth.user?.id) return load(retry)
      })
    }
    if (status.value === 'error' && !retry) return Promise.reject(error.value)

    const request = revision
    const operation = Promise.resolve()
      .then(async () => {
        if (request !== revision) return
        const result = await read()
        if (request !== revision) return
        if (result == null) throw new Error('Missing catalog data')
        data.value = updates.reduce<T>((value, apply) => apply(value), result)
        status.value = 'ready'
      })
      .catch((failure: unknown) => {
        if (request !== revision) return
        error.value = failure
        status.value = 'error'
        throw failure
      })
      .finally(() => {
        if (pending === operation) {
          pending = undefined
          updates = []
        }
      })
    pending = operation
    error.value = null
    status.value = 'loading'
    return pending
  }

  return {
    data,
    status,
    error,
    load: () => load(),
    retry: () => load(true),
    invalidate,
    update,
    replace,
    mutate,
  }
}
