import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { logger } from '@/lib/logger'

describe('logger', () => {
  let logSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function parseLog(spy: ReturnType<typeof vi.spyOn>): Record<string, unknown> {
    return JSON.parse(spy.mock.calls[0][0] as string)
  }

  describe('info', () => {
    it('outputs JSON with level "info", message, and timestamp', () => {
      logger.info('test message')
      const output = parseLog(logSpy)
      expect(output.level).toBe('info')
      expect(output.message).toBe('test message')
      expect(output.timestamp).toBeDefined()
      expect(typeof output.timestamp).toBe('string')
    })
  })

  describe('warn', () => {
    it('outputs JSON with level "warn"', () => {
      logger.warn('warning message')
      const output = parseLog(warnSpy)
      expect(output.level).toBe('warn')
      expect(output.message).toBe('warning message')
      expect(output.timestamp).toBeDefined()
    })
  })

  describe('error', () => {
    it('outputs JSON with level "error", errorName, and errorMessage', () => {
      const err = new TypeError('something broke')
      logger.error('failure', err)
      const output = parseLog(errorSpy)
      expect(output.level).toBe('error')
      expect(output.message).toBe('failure')
      expect(output.errorName).toBe('TypeError')
      expect(output.errorMessage).toBe('something broke')
      expect(output.timestamp).toBeDefined()
    })

    it('handles non-Error objects (strings, etc.)', () => {
      logger.error('failure', 'string error')
      const output = parseLog(errorSpy)
      expect(output.level).toBe('error')
      expect(output.errorMessage).toBe('string error')
      expect(output).not.toHaveProperty('errorName')
    })
  })

  describe('redaction', () => {
    it('replaces password fields with [REDACTED]', () => {
      logger.info('login', { password: 'secret123' })
      const output = parseLog(logSpy)
      expect(output.password).toBe('[REDACTED]')
    })

    it('replaces token fields with [REDACTED]', () => {
      logger.info('auth', { token: 'abc123' })
      const output = parseLog(logSpy)
      expect(output.token).toBe('[REDACTED]')
    })

    it('redacts nested objects with sensitive keys', () => {
      logger.info('data', { user: { password: 'hidden', name: 'Alice' } })
      const output = parseLog(logSpy)
      const user = output.user as Record<string, unknown>
      expect(user.password).toBe('[REDACTED]')
      expect(user.name).toBe('Alice')
    })

    it('preserves non-sensitive fields', () => {
      logger.info('data', { username: 'alice', age: 30 })
      const output = parseLog(logSpy)
      expect(output.username).toBe('alice')
      expect(output.age).toBe(30)
    })

    it('performs case-insensitive matching (e.g., Password, TOKEN)', () => {
      logger.info('data', { Password: 'secret', TOKEN: 'abc' })
      const output = parseLog(logSpy)
      expect(output.Password).toBe('[REDACTED]')
      expect(output.TOKEN).toBe('[REDACTED]')
    })

    it('redacts multiple sensitive keys in one object', () => {
      logger.info('data', {
        password: 'p',
        token: 't',
        secret: 's',
        authorization: 'a',
      })
      const output = parseLog(logSpy)
      expect(output.password).toBe('[REDACTED]')
      expect(output.token).toBe('[REDACTED]')
      expect(output.secret).toBe('[REDACTED]')
      expect(output.authorization).toBe('[REDACTED]')
    })
  })
})
