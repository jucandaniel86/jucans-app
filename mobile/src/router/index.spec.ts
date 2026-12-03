// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import router from '@/router'

describe('shopping navigation routes', () => {
  it('keeps management and the current list on separate routes', () => {
    const management = router.resolve({ name: 'shopping-lists' })
    const current = router.resolve({ name: 'shopping-list' })
    expect(management.path).toBe('/shopping-lists')
    expect(management.matched.at(-1)?.redirect).toBeUndefined()
    expect(management.meta.shoppingDetail).toBeUndefined()
    expect(current.path).toBe('/shopping-list')
    expect(current.meta.shoppingDetail).toBe(true)
  })

  it('resolves history separately from existing detail links', () => {
    const history = router.resolve('/shopping-lists/history')
    const detail = router.resolve('/shopping-lists/18')
    expect(history.name).toBe('shopping-history')
    expect(history.meta.requiresAuth).toBe(true)
    expect(history.meta.shoppingDetail).toBeUndefined()
    expect(history.matched.at(-1)?.props.default).toEqual({ showHistory: true })
    expect(detail.name).toBe('shopping-list-detail')
    expect(detail.params.id).toBe('18')
    expect(detail.meta.requiresAuth).toBe(true)
    expect(detail.meta.shoppingDetail).toBe(true)
  })
})
