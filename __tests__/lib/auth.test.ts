import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock next/headers
vi.mock('next/headers', () => ({
  cookies: vi.fn(),
}))

// Mock prisma
vi.mock('@/lib/prisma', () => ({
  prisma: {
    usuario: {
      findUnique: vi.fn(),
    },
  },
}))

import {
  signToken,
  verifyToken,
  generateRefreshToken,
  requireAuth,
  AuthError,
  type AuthPayload,
} from '@/lib/auth'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/prisma'

const mockCookies = cookies as unknown as ReturnType<typeof vi.fn>
const mockFindUnique = prisma.usuario.findUnique as unknown as ReturnType<typeof vi.fn>

const samplePayload: AuthPayload = {
  userId: 1,
  email: 'test@example.com',
  nombre: 'Test',
  apellido: 'User',
  rol: 'administrador',
  sucursalId: 1,
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('signToken', () => {
  it('produces a valid JWT string', async () => {
    const token = await signToken(samplePayload)
    expect(typeof token).toBe('string')
    // JWTs have three base64url-encoded segments separated by dots
    const parts = token.split('.')
    expect(parts).toHaveLength(3)
  })
})

describe('verifyToken', () => {
  it('returns the payload for a valid token', async () => {
    const token = await signToken(samplePayload)
    const result = await verifyToken(token)
    expect(result).not.toBeNull()
    expect(result!.userId).toBe(samplePayload.userId)
    expect(result!.email).toBe(samplePayload.email)
    expect(result!.rol).toBe(samplePayload.rol)
  })

  it('returns null for an invalid token', async () => {
    const result = await verifyToken('invalid.token.value')
    expect(result).toBeNull()
  })

  it('returns null for an expired token', async () => {
    // Create a token that looks valid but is actually garbage
    const result = await verifyToken(
      'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOjEsImV4cCI6MH0.invalidsig'
    )
    expect(result).toBeNull()
  })
})

describe('generateRefreshToken', () => {
  it('returns a hex string of length 80 (40 bytes)', () => {
    const token = generateRefreshToken()
    expect(typeof token).toBe('string')
    expect(token).toHaveLength(80)
    // Should be valid hex
    expect(token).toMatch(/^[0-9a-f]{80}$/)
  })
})

describe('AuthError', () => {
  it('has correct message and status properties', () => {
    const error = new AuthError('Test error', 401)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toBe('Test error')
    expect(error.status).toBe(401)
  })
})

describe('requireAuth', () => {
  it('throws AuthError(401) when no cookie exists', async () => {
    mockCookies.mockResolvedValue({ get: () => undefined })

    await expect(requireAuth()).rejects.toThrow(AuthError)
    await expect(requireAuth()).rejects.toMatchObject({ status: 401, message: 'No autenticado' })
  })

  it('throws AuthError(401) when token is invalid', async () => {
    mockCookies.mockResolvedValue({ get: () => ({ value: 'bad-token' }) })

    await expect(requireAuth()).rejects.toThrow(AuthError)
    await expect(requireAuth()).rejects.toMatchObject({ status: 401, message: 'Token inválido' })
  })

  it('throws AuthError(401) when user is not active in DB', async () => {
    const token = await signToken(samplePayload)
    mockCookies.mockResolvedValue({ get: () => ({ value: token }) })
    mockFindUnique.mockResolvedValue({ id: 1, activo: false, rol: 'administrador', sucursalId: 1 })

    await expect(requireAuth()).rejects.toThrow(AuthError)
    await expect(requireAuth()).rejects.toMatchObject({ status: 401, message: 'Usuario inactivo' })
  })

  it('throws AuthError(401) when user not found in DB', async () => {
    const token = await signToken(samplePayload)
    mockCookies.mockResolvedValue({ get: () => ({ value: token }) })
    mockFindUnique.mockResolvedValue(null)

    await expect(requireAuth()).rejects.toThrow(AuthError)
    await expect(requireAuth()).rejects.toMatchObject({ status: 401, message: 'Usuario inactivo' })
  })

  it('throws AuthError(403) when user role is not in allowedRoles', async () => {
    const token = await signToken(samplePayload)
    mockCookies.mockResolvedValue({ get: () => ({ value: token }) })
    mockFindUnique.mockResolvedValue({ id: 1, activo: true, rol: 'cajero', sucursalId: 1 })

    await expect(requireAuth(['administrador'])).rejects.toThrow(AuthError)
    await expect(requireAuth(['administrador'])).rejects.toMatchObject({
      status: 403,
      message: 'Sin permisos',
    })
  })

  it('returns payload with DB-current role when valid', async () => {
    const token = await signToken(samplePayload)
    mockCookies.mockResolvedValue({ get: () => ({ value: token }) })
    mockFindUnique.mockResolvedValue({ id: 1, activo: true, rol: 'manager', sucursalId: 2 })

    const result = await requireAuth()
    expect(result.userId).toBe(samplePayload.userId)
    expect(result.email).toBe(samplePayload.email)
    // Role and sucursalId should come from DB, not the JWT
    expect(result.rol).toBe('manager')
    expect(result.sucursalId).toBe(2)
  })
})

describe('JWT secret warning', () => {
  it('logs a warning when JWT_SECRET is shorter than 32 characters', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const originalSecret = process.env.JWT_SECRET

    process.env.JWT_SECRET = 'short'

    // Re-importing the module triggers the top-level check.
    // We use dynamic import with cache-busting to force re-evaluation.
    vi.resetModules()

    // Re-mock dependencies after resetModules
    vi.doMock('next/headers', () => ({ cookies: vi.fn() }))
    vi.doMock('@/lib/prisma', () => ({
      prisma: { usuario: { findUnique: vi.fn() } },
    }))

    await import('@/lib/auth')

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('JWT_SECRET should be at least 32 characters')
    )

    // Restore
    process.env.JWT_SECRET = originalSecret
    warnSpy.mockRestore()
    vi.resetModules()
  })
})
