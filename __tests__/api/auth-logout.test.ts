import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockCookieGet = vi.fn()
const mockCookieSet = vi.fn()
const mockCookieDelete = vi.fn()

vi.mock('next/headers', () => ({
  cookies: vi.fn(() =>
    Promise.resolve({
      get: mockCookieGet,
      set: mockCookieSet,
      delete: mockCookieDelete,
    }),
  ),
}))

vi.mock('@/lib/auth', () => ({
  verifyToken: vi.fn(),
  COOKIE_NAME: 'ag_token',
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    refreshToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock('@/lib/audit', () => ({
  audit: vi.fn(),
  getClientIp: vi.fn(() => '127.0.0.1'),
}))

// ---------------------------------------------------------------------------
// Import AFTER mocks
// ---------------------------------------------------------------------------
import { POST } from '@/app/api/auth/logout/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit } from '@/lib/audit'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq() {
  return new Request('http://localhost/api/auth/logout', { method: 'POST' })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/auth/logout', () => {
  it('returns { ok: true } even without a token', async () => {
    mockCookieGet.mockReturnValue(undefined)

    const res = await POST(makeReq())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.ok).toBe(true)
  })

  it('deletes the auth cookie', async () => {
    mockCookieGet.mockReturnValue(undefined)

    await POST(makeReq())
    expect(mockCookieDelete).toHaveBeenCalledWith('ag_token')
  })

  it('logs an audit LOGOUT event when user was authenticated', async () => {
    const payload = {
      userId: 1,
      email: 'user@test.com',
      nombre: 'Test',
      apellido: 'User',
      rol: 'cajero' as const,
      sucursalId: 10,
    }
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'ag_token') return { value: 'valid-token' }
      return undefined
    })
    vi.mocked(verifyToken).mockResolvedValue(payload)

    await POST(makeReq())

    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'LOGOUT',
        actorId: 1,
        actorEmail: 'user@test.com',
      }),
    )
  })

  it('revokes refresh token in DB if present', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'ag_token') return undefined
      if (name === 'ag_refresh') return { value: 'refresh-tok' }
      return undefined
    })
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue({
      id: 99,
      token: 'refresh-tok',
    } as any)

    await POST(makeReq())

    expect(prisma.refreshToken.update).toHaveBeenCalledWith({
      where: { id: 99 },
      data: { revocado: true },
    })
  })
})
