import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import rateLimit from '@/lib/rate-limit'

describe('rateLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('check returns success=true and correct remaining for first request', () => {
    const limiter = rateLimit({ interval: 60_000 })
    const result = limiter.check(10, 'token-a')
    expect(result.success).toBe(true)
    expect(result.remaining).toBe(9) // limit (10) - 1
  })

  it('check decrements remaining correctly on subsequent requests', () => {
    const limiter = rateLimit({ interval: 60_000 })

    const r1 = limiter.check(5, 'token-b')
    expect(r1.remaining).toBe(4)

    const r2 = limiter.check(5, 'token-b')
    expect(r2.remaining).toBe(3)

    const r3 = limiter.check(5, 'token-b')
    expect(r3.remaining).toBe(2)
  })

  it('check returns success=false when limit is exceeded', () => {
    const limiter = rateLimit({ interval: 60_000 })

    // Use all 3 allowed requests
    limiter.check(3, 'token-c') // count=1, remaining=2
    limiter.check(3, 'token-c') // count=2, remaining=1
    limiter.check(3, 'token-c') // count=3, remaining=0

    // This one exceeds the limit (count=4 > limit=3)
    const result = limiter.check(3, 'token-c')
    expect(result.success).toBe(false)
    expect(result.remaining).toBe(0)
  })

  it('different tokens have independent counts', () => {
    const limiter = rateLimit({ interval: 60_000 })

    limiter.check(2, 'user-1')
    limiter.check(2, 'user-1') // count=2, remaining=0

    // user-2 should still have full allowance
    const result = limiter.check(2, 'user-2')
    expect(result.success).toBe(true)
    expect(result.remaining).toBe(1)
  })

  it('expired entries are reset after interval elapses', () => {
    const limiter = rateLimit({ interval: 10_000 })

    // Use up all requests
    limiter.check(1, 'token-d') // count=1, remaining=0
    const exceeded = limiter.check(1, 'token-d') // count=2 > 1
    expect(exceeded.success).toBe(false)

    // Advance time past the interval so the entry expires
    vi.advanceTimersByTime(11_000)

    // The entry should now be treated as expired and reset
    const afterReset = limiter.check(1, 'token-d')
    expect(afterReset.success).toBe(true)
    expect(afterReset.remaining).toBe(0)
  })

  it('cache respects uniqueTokenPerInterval limit and evicts oldest', () => {
    const limiter = rateLimit({ interval: 60_000, uniqueTokenPerInterval: 2 })

    // Add two tokens to fill the cache
    limiter.check(10, 'first')
    vi.advanceTimersByTime(1) // ensure different expiresAt timestamps
    limiter.check(10, 'second')
    vi.advanceTimersByTime(1)

    // Adding a third token should evict the oldest ('first')
    limiter.check(10, 'third')

    // 'first' was evicted, so next check creates a fresh entry (count=1)
    const result = limiter.check(10, 'first')
    // If it were NOT evicted, remaining would be 8 (count would be 3).
    // Since it was evicted, it's a fresh entry: remaining = 10 - 1 = 9
    expect(result.remaining).toBe(9)
  })
})
