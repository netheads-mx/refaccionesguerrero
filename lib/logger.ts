const REDACTED_KEYS = ['password', 'token', 'secret', 'authorization', 'cookie', 'mfaSecret', 'DATABASE_URL']

function redact(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj
  if (typeof obj === 'string') return obj
  if (typeof obj !== 'object') return obj

  if (obj instanceof Error) {
    return { name: obj.name, message: obj.message, stack: obj.stack }
  }

  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (REDACTED_KEYS.some(k => key.toLowerCase().includes(k.toLowerCase()))) {
      result[key] = '[REDACTED]'
    } else if (typeof value === 'object' && value !== null) {
      result[key] = redact(value)
    } else {
      result[key] = value
    }
  }
  return result
}

export const logger = {
  info(message: string, data?: Record<string, unknown>) {
    console.log(JSON.stringify({ level: 'info', message, ...redact(data ?? {}) as object, timestamp: new Date().toISOString() }))
  },
  warn(message: string, data?: Record<string, unknown>) {
    console.warn(JSON.stringify({ level: 'warn', message, ...redact(data ?? {}) as object, timestamp: new Date().toISOString() }))
  },
  error(message: string, error?: unknown, data?: Record<string, unknown>) {
    const errInfo = error instanceof Error
      ? { errorName: error.name, errorMessage: error.message }
      : { errorMessage: String(error) }
    console.error(JSON.stringify({ level: 'error', message, ...errInfo, ...redact(data ?? {}) as object, timestamp: new Date().toISOString() }))
  },
}
