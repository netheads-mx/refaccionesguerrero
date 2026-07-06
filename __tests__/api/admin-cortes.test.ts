import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    corteCaja: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}))

vi.mock('@/lib/auth', () => ({
  verifyToken: vi.fn(),
  COOKIE_NAME: 'ag_token',
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(() =>
    Promise.resolve({
      get: vi.fn((name: string) =>
        name === 'ag_token' ? { value: 'mock-token' } : undefined,
      ),
    }),
  ),
}))

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { GET } from '@/app/api/admin/cortes/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN_USER = { userId: 1, email: 'admin@test.com', nombre: 'Admin', apellido: 'Test', rol: 'administrador' as const, sucursalId: null }
const MANAGER_USER = { userId: 2, email: 'mgr@test.com', nombre: 'Mgr', apellido: 'Test', rol: 'manager' as const, sucursalId: 5 }
const CAJERO_USER = { userId: 3, email: 'cajero@test.com', nombre: 'Cajero', apellido: 'Test', rol: 'cajero' as const, sucursalId: 1 }

function getReq(params?: Record<string, string>) {
  const url = new URL('http://localhost/api/admin/cortes')
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  return new NextRequest(url)
}

beforeEach(() => vi.clearAllMocks())

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /api/admin/cortes', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await GET(getReq())
    expect(res.status).toBe(401)
  })

  it('returns 401 for cajero role', async () => {
    vi.mocked(verifyToken).mockResolvedValue(CAJERO_USER)
    const res = await GET(getReq())
    expect(res.status).toBe(401)
  })

  it('returns paginated cortes for admin', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.corteCaja.count).mockResolvedValue(1)
    vi.mocked(prisma.corteCaja.findMany).mockResolvedValue([{ id: 1 }] as any)

    const res = await GET(getReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toHaveProperty('data')
    expect(body).toHaveProperty('total', 1)
    expect(body).toHaveProperty('page', 1)
    expect(body).toHaveProperty('totalPages', 1)
  })

  it('manager is scoped to their own branch', async () => {
    vi.mocked(verifyToken).mockResolvedValue(MANAGER_USER)
    vi.mocked(prisma.corteCaja.count).mockResolvedValue(0)
    vi.mocked(prisma.corteCaja.findMany).mockResolvedValue([])

    await GET(getReq({ sucursalId: '99' }))

    // Manager should use their own sucursalId, not the requested one
    expect(prisma.corteCaja.count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ sucursalId: 5 }) })
    )
  })

  it('rejects invalid limit values', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.corteCaja.count).mockResolvedValue(0)
    vi.mocked(prisma.corteCaja.findMany).mockResolvedValue([])

    await GET(getReq({ limit: '999' }))

    expect(prisma.corteCaja.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 20 })
    )
  })

  it('passes date filters correctly', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.corteCaja.count).mockResolvedValue(0)
    vi.mocked(prisma.corteCaja.findMany).mockResolvedValue([])

    await GET(getReq({ desde: '2025-01-01', hasta: '2025-01-31' }))

    expect(prisma.corteCaja.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fecha: expect.objectContaining({
            gte: expect.any(Date),
            lte: expect.any(Date),
          }),
        }),
      })
    )
  })
})
