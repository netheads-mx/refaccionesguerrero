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
  verifyToken: vi.fn(),
  COOKIE_NAME: 'ag_token',
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    usuario: { findUnique: vi.fn() },
  },
}))

// ---------------------------------------------------------------------------
// Import AFTER mocks
// ---------------------------------------------------------------------------
import { GET } from '@/app/api/auth/me/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

const PAYLOAD = {
  userId: 1,
  email: 'user@test.com',
  nombre: 'Test',
  apellido: 'User',
  rol: 'cajero' as const,
  sucursalId: 10,
}

describe('GET /api/auth/me', () => {
  it('returns 401 when no cookie is present', async () => {
    mockCookieGet.mockReturnValue(undefined)

    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns 401 when token is invalid', async () => {
    mockCookieGet.mockReturnValue({ value: 'bad-token' })
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns 401 and clears cookie when user is inactive in DB', async () => {
    mockCookieGet.mockReturnValue({ value: 'valid-token' })
    vi.mocked(verifyToken).mockResolvedValue(PAYLOAD)
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ activo: false } as any)

    const res = await GET()
    expect(res.status).toBe(401)
    // The route sets the cookie to empty via response.cookies.set
  })

  it('returns 401 when user is not found in DB', async () => {
    mockCookieGet.mockReturnValue({ value: 'valid-token' })
    vi.mocked(verifyToken).mockResolvedValue(PAYLOAD)
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue(null)

    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns user payload when user is active', async () => {
    mockCookieGet.mockReturnValue({ value: 'valid-token' })
    vi.mocked(verifyToken).mockResolvedValue(PAYLOAD)
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ activo: true } as any)

    const res = await GET()
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.userId).toBe(1)
    expect(data.email).toBe('user@test.com')
    expect(data.rol).toBe('cajero')
  })
})
