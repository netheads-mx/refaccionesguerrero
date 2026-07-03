/**
 * In-memory rate limiter with periodic cleanup.
 *
 * LIMITATION: This is process-local and resets on server restart.
 * For multi-instance or serverless deployments, use Redis (e.g., @upstash/ratelimit).
 */

interface RateLimitEntry {
  count: number
  expiresAt: number
}

const rateLimit = (options: { interval: number; uniqueTokenPerInterval?: number }) => {
  const tokenCache = new Map<string, RateLimitEntry>()
  const maxTokens = options.uniqueTokenPerInterval ?? 500

  // Periodic cleanup every interval
  const cleanupInterval = setInterval(() => {
    const now = Date.now()
    for (const [key, entry] of tokenCache) {
      if (entry.expiresAt < now) tokenCache.delete(key)
    }
  }, options.interval)

  // Prevent the interval from keeping the process alive
  if (cleanupInterval.unref) cleanupInterval.unref()

  return {
    check: (limit: number, token: string): { success: boolean; remaining: number } => {
      const now = Date.now()
      const entry = tokenCache.get(token)

      // Evict if expired
      if (entry && entry.expiresAt < now) {
        tokenCache.delete(token)
      }

      const current = tokenCache.get(token)
      if (!current) {
        // Evict oldest entries if cache is full
        if (tokenCache.size >= maxTokens) {
          const oldest = [...tokenCache.entries()]
            .sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0]
          if (oldest) tokenCache.delete(oldest[0])
        }
        tokenCache.set(token, { count: 1, expiresAt: now + options.interval })
        return { success: true, remaining: limit - 1 }
      }

      current.count++
      if (current.count > limit) {
        return { success: false, remaining: 0 }
      }
      return { success: true, remaining: limit - current.count }
    }
  }
}

export default rateLimit
