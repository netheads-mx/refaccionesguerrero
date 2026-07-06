import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockCookieGet = vi.fn()
const mockCookieSet = vi.fn()

vi.mock('next/headers', () => ({
  cookies: vi.fn(() =>
    Promise.resolve({
      get: mockCookieGet,
      set: mockCookieSet,
    }),
  ),
}))

vi.mock('@/lib/auth', () => ({
  signToken: vi.fn(() => Promise.resolve('new-jwt')),
  generateRefreshToken: vi.fn(() => 'new-refresh-token'),
  COOKIE_NAME: 'ag_token',
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    refreshToken: {
      findUnique: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    $transaction: vi.fn((arr: unknown[]) => Promise.resolve(arr)),
  },
}))

// ---------------------------------------------------------------------------
// Import AFTER mocks
// ---------------------------------------------------------------------------
import { POST } from '@/app/api/auth/refresh/route'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

const fakeUser = {
  id: 1,
  email: 'user@test.com',
  nombre: 'Test',
  apellido: 'User',
  rol: 'cajero',
  sucursalId: 10,
  activo: true,
}

describe('POST /api/auth/refresh', () => {
  it('returns 401 when no refresh token cookie exists', async () => {
    mockCookieGet.mockReturnValue(undefined)

    const res = await POST()
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.error).toContain('No refresh token')
  })

  it('returns 401 when refresh token is revoked', async () => {
    mockCookieGet.mockReturnValue({ value: 'revoked-token' })
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue({
      id: 1,
      token: 'revoked-token',
      revocado: true,
      expiraEn: new Date(Date.now() + 100000),
      usuario: fakeUser,
    } as any)

    const res = await POST()
    expect(res.status).toBe(401)
  })

  it('returns 401 when refresh token is expired', async () => {
    mockCookieGet.mockReturnValue({ value: 'expired-token' })
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue({
      id: 1,
      token: 'expired-token',
      revocado: false,
      expiraEn: new Date(Date.now() - 100000), // expired
      usuario: fakeUser,
    } as any)

    const res = await POST()
    expect(res.status).toBe(401)
  })

  it('returns 401 when user is inactive', async () => {
    mockCookieGet.mockReturnValue({ value: 'valid-token' })
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue({
      id: 1,
      token: 'valid-token',
      revocado: false,
      expiraEn: new Date(Date.now() + 100000),
      usuario: { ...fakeUser, activo: false },
    } as any)

    const res = await POST()
    expect(res.status).toBe(401)
  })

  it('returns 401 when refresh token is not found in DB', async () => {
    mockCookieGet.mockReturnValue({ value: 'unknown-token' })
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue(null)

    const res = await POST()
    expect(res.status).toBe(401)
  })

  it('returns success and rotates tokens when valid', async () => {
    mockCookieGet.mockReturnValue({ value: 'valid-token' })
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue({
      id: 1,
      token: 'valid-token',
      revocado: false,
      expiraEn: new Date(Date.now() + 100000),
      usuario: fakeUser,
    } as any)

    const res = await POST()
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.success).toBe(true)

    // Should set both cookies (JWT and new refresh token)
    expect(mockCookieSet).toHaveBeenCalledWith(
      'ag_token',
      'new-jwt',
      expect.objectContaining({ httpOnly: true }),
    )
    expect(mockCookieSet).toHaveBeenCalledWith(
      'ag_refresh',
      'new-refresh-token',
      expect.objectContaining({ httpOnly: true }),
    )
  })
})
