import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Hoist mocks that need to be referenced in vi.mock factories
const { mockRateLimitCheck, mockCookieSet } = vi.hoisted(() => ({
  mockRateLimitCheck: vi.fn(() => ({ success: true, remaining: 4 })),
  mockCookieSet: vi.fn(),
}))

// Mock dependencies before importing the route
vi.mock('@/lib/prisma', () => ({
  prisma: {
    usuario: { findUnique: vi.fn() },
    refreshToken: { create: vi.fn() },
  },
}))

vi.mock('bcryptjs', () => ({
  default: {
    compare: vi.fn(),
  },
}))

vi.mock('@/lib/auth', () => ({
  signToken: vi.fn(() => Promise.resolve('mock-jwt')),
  generateRefreshToken: vi.fn(() => 'mock-refresh-token'),
  COOKIE_NAME: 'ag_token',
}))

vi.mock('@/lib/audit', () => ({
  audit: vi.fn(() => Promise.resolve()),
  getClientIp: vi.fn(() => '127.0.0.1'),
}))

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn() },
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(() => Promise.resolve({
    set: mockCookieSet,
  })),
}))

vi.mock('@/lib/rate-limit', () => ({
  default: vi.fn(() => ({
    check: mockRateLimitCheck,
  })),
}))

import { POST } from '@/app/api/auth/login/route'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { audit } from '@/lib/audit'
import { signToken, generateRefreshToken } from '@/lib/auth'

const mockFindUnique = vi.mocked(prisma.usuario.findUnique)
const mockCompare = vi.mocked(bcrypt.compare)
const mockAudit = vi.mocked(audit)

const makeReq = (body: Record<string, unknown>) => {
  return new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const fakeUser = {
  id: 1,
  email: 'test@example.com',
  nombre: 'Test',
  apellido: 'User',
  password: '$2a$10$hashedpassword',
  rol: 'administrador',
  sucursalId: 1,
  mfaEnabled: false,
}

beforeEach(() => {
  vi.clearAllMocks()

  // Reset the rate limiter mock to return success by default
  mockRateLimitCheck.mockReturnValue({ success: true, remaining: 4 })
})

describe('POST /api/auth/login', () => {
  it('returns 400 when email is missing', async () => {
    const res = await POST(makeReq({ password: 'secret' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('Email y contrase\u00f1a requeridos')
  })

  it('returns 400 when password is missing', async () => {
    const res = await POST(makeReq({ email: 'test@example.com' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('Email y contrase\u00f1a requeridos')
  })

  it('returns 401 when user is not found', async () => {
    mockFindUnique.mockResolvedValue(null)

    const res = await POST(makeReq({ email: 'nobody@example.com', password: 'secret' }))
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Credenciales inv\u00e1lidas')
  })

  it('returns 401 when user is not active (findUnique with activo: true returns null)', async () => {
    // The query filters by activo: true, so an inactive user returns null
    mockFindUnique.mockResolvedValue(null)

    const res = await POST(makeReq({ email: 'inactive@example.com', password: 'secret' }))
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Credenciales inv\u00e1lidas')
  })

  it('returns 401 when password is wrong', async () => {
    mockFindUnique.mockResolvedValue(fakeUser as any)
    mockCompare.mockResolvedValue(false as never)

    const res = await POST(makeReq({ email: 'test@example.com', password: 'wrong' }))
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Credenciales inv\u00e1lidas')
  })

  it('returns 200 with user data on successful login (non-MFA)', async () => {
    mockFindUnique.mockResolvedValue(fakeUser as any)
    mockCompare.mockResolvedValue(true as never)

    const res = await POST(makeReq({ email: 'test@example.com', password: 'correct' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rol).toBe('administrador')
    expect(body.nombre).toBe('Test')
  })

  it('returns response with mfaRequired=true when user has MFA enabled', async () => {
    const mfaUser = { ...fakeUser, mfaEnabled: true }
    mockFindUnique.mockResolvedValue(mfaUser as any)
    mockCompare.mockResolvedValue(true as never)

    const res = await POST(makeReq({ email: 'test@example.com', password: 'correct' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.mfaRequired).toBe(true)
    expect(body.mfaToken).toBeDefined()
  })

  it('calls audit with LOGIN_SUCCESS on successful login', async () => {
    mockFindUnique.mockResolvedValue(fakeUser as any)
    mockCompare.mockResolvedValue(true as never)

    await POST(makeReq({ email: 'test@example.com', password: 'correct' }))

    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'LOGIN_SUCCESS',
        actorId: fakeUser.id,
        actorEmail: fakeUser.email,
      })
    )
  })

  it('calls audit with LOGIN_FAILED on failed login', async () => {
    mockFindUnique.mockResolvedValue(null)

    await POST(makeReq({ email: 'bad@example.com', password: 'wrong' }))

    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'LOGIN_FAILED',
        actorEmail: 'bad@example.com',
      })
    )
  })

  it('returns 429 when rate limited', async () => {
    mockRateLimitCheck.mockReturnValue({ success: false, remaining: 0 })

    const res = await POST(makeReq({ email: 'test@example.com', password: 'secret' }))
    expect(res.status).toBe(429)
    const body = await res.json()
    expect(body.error).toContain('Demasiados intentos')
  })
})
