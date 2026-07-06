import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    producto: { findMany: vi.fn() },
    cotizacion: { create: vi.fn(), findMany: vi.fn() },
  },
}))

vi.mock('@/lib/auth', () => ({
  verifyToken: vi.fn(),
  COOKIE_NAME: 'ag_token',
}))

vi.mock('@/lib/audit', () => ({
  audit: vi.fn(),
  getClientIp: vi.fn(() => '127.0.0.1'),
}))

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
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
// Import AFTER mocks
// ---------------------------------------------------------------------------
import { POST, GET } from '@/app/api/cotizaciones/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/cotizaciones', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

function getReq(params?: Record<string, string>) {
  const url = new URL('http://localhost/api/cotizaciones')
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  }
  return new NextRequest(url)
}

const VALID_USER = {
  userId: 1,
  email: 'cajero@test.com',
  nombre: 'Test',
  apellido: 'User',
  rol: 'cajero' as const,
  sucursalId: 10,
}

const ADMIN_USER = {
  userId: 2,
  email: 'admin@test.com',
  nombre: 'Admin',
  apellido: 'User',
  rol: 'administrador' as const,
  sucursalId: 10,
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/cotizaciones', () => {
  it('returns 400 when items array is empty', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(postReq({ items: [] }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toBe('Datos incompletos')
  })

  it('successfully creates a cotizacion with 30-day expiraEn', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    // Products in DB
    vi.mocked(prisma.producto.findMany).mockResolvedValue([
      { id: 1, precioUnitario: 100 },
    ] as any)

    const createdCotizacion = { id: 55, total: 200 }
    vi.mocked(prisma.cotizacion.create).mockResolvedValue(createdCotizacion as any)

    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)

    const res = await POST(
      postReq({
        items: [{ productoId: 1, cantidad: 2, precioUnit: 100, subtotal: 200 }],
      }),
    )

    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.id).toBe(55)

    // Verify expiraEn is ~30 days from now
    const createCall = vi.mocked(prisma.cotizacion.create).mock.calls[0][0]
    const expiraEn = (createCall as any).data.expiraEn as Date
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000
    expect(expiraEn.getTime()).toBe(now + thirtyDaysMs)

    vi.spyOn(Date, 'now').mockRestore()
  })
})

describe('GET /api/cotizaciones', () => {
  it('returns paginated results with default take=50', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.cotizacion.findMany).mockResolvedValue([])

    const res = await GET(getReq())
    expect(res.status).toBe(200)

    expect(prisma.cotizacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 50,
      }),
    )
  })

  it('respects custom skip and take query params', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.cotizacion.findMany).mockResolvedValue([])

    const res = await GET(getReq({ skip: '10', take: '25' }))
    expect(res.status).toBe(200)

    expect(prisma.cotizacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 10,
        take: 25,
      }),
    )
  })
})
