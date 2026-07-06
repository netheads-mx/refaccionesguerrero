import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    venta: {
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
import { GET } from '@/app/api/admin/ventas/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN_USER = { userId: 1, email: 'admin@test.com', nombre: 'Admin', apellido: 'Test', rol: 'administrador' as const, sucursalId: null }
const CAJERO_USER = { userId: 2, email: 'cajero@test.com', nombre: 'Cajero', apellido: 'Test', rol: 'cajero' as const, sucursalId: 1 }

function getReq(params?: Record<string, string>) {
  const url = new URL('http://localhost/api/admin/ventas')
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  return new NextRequest(url)
}

beforeEach(() => vi.clearAllMocks())

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /api/admin/ventas', () => {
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

  it('returns paginated ventas for admin', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.count).mockResolvedValue(2)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([{ id: 1 }, { id: 2 }] as any)

    const res = await GET(getReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data).toHaveLength(2)
    expect(body.total).toBe(2)
    expect(body.page).toBe(1)
    expect(body.limit).toBe(20)
  })

  it('applies filters from query params', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.count).mockResolvedValue(0)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    await GET(getReq({ metodoPago: 'efectivo', sucursalId: '3' }))

    expect(prisma.venta.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ metodoPago: 'efectivo', sucursalId: 3 }),
      })
    )
  })

  it('applies date range filters', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.count).mockResolvedValue(0)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    await GET(getReq({ fechaDesde: '2025-06-01', fechaHasta: '2025-06-30' }))

    expect(prisma.venta.count).toHaveBeenCalledWith(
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

  it('defaults invalid limit to 20', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.count).mockResolvedValue(0)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    await GET(getReq({ limit: '999' }))

    expect(prisma.venta.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 20 })
    )
  })

  it('respects pagination skip', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.count).mockResolvedValue(50)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    await GET(getReq({ page: '3', limit: '10' }))

    expect(prisma.venta.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 10 })
    )
  })
})
