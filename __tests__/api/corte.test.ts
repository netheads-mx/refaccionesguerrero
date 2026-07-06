import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockTxCorteCajaCreate = vi.fn()
const mockTxVentaUpdateMany = vi.fn()
const mockTxGastoCajaCreateMany = vi.fn()

vi.mock('@/lib/prisma', () => ({
  prisma: {
    venta: { findMany: vi.fn() },
    corteCaja: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        corteCaja: { create: mockTxCorteCajaCreate },
        venta: { updateMany: mockTxVentaUpdateMany },
        gastoCaja: { createMany: mockTxGastoCajaCreateMany },
      })
    ),
  },
}))

vi.mock('@/lib/auth', () => ({
  verifyToken: vi.fn(),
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
import { GET, POST } from '@/app/api/corte/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit } from '@/lib/audit'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN_USER = { userId: 1, email: 'admin@test.com', nombre: 'Admin', apellido: 'Test', rol: 'administrador' as const, sucursalId: 1 }
const CAJERO_USER = { userId: 2, email: 'cajero@test.com', nombre: 'Cajero', apellido: 'Test', rol: 'cajero' as const, sucursalId: 1 }

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/corte', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

function getReq(params?: Record<string, string>) {
  const url = new URL('http://localhost/api/corte')
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  return new NextRequest(url)
}

beforeEach(() => {
  vi.clearAllMocks()
  mockTxCorteCajaCreate.mockResolvedValue({ id: 100 })
  mockTxVentaUpdateMany.mockResolvedValue({ count: 1 })
  mockTxGastoCajaCreateMany.mockResolvedValue({ count: 0 })
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/corte', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await POST(postReq({ sucursalId: 1 }))
    expect(res.status).toBe(401)
  })

  it('returns 400 when sucursal is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue({ ...ADMIN_USER, sucursalId: null })
    const res = await POST(postReq({}))
    expect(res.status).toBe(400)
  })

  it('returns 403 when cajero tries another branch', async () => {
    vi.mocked(verifyToken).mockResolvedValue(CAJERO_USER)
    const res = await POST(postReq({ sucursalId: 99 }))
    expect(res.status).toBe(403)
  })

  it('returns 422 when no pending ventas', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    const res = await POST(postReq({ sucursalId: 1 }))
    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.error).toContain('No hay ventas')
  })

  it('returns 409 when corte already exists for today', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([
      { id: 1, metodoPago: 'efectivo', subtotal: 100, totalConIva: 116 },
    ] as any)
    vi.mocked(prisma.corteCaja.findUnique).mockResolvedValue({ id: 50 } as any)

    const res = await POST(postReq({ sucursalId: 1 }))
    expect(res.status).toBe(409)
  })

  it('creates corte and returns 201', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([
      { id: 1, metodoPago: 'efectivo', subtotal: 100, totalConIva: 116 },
      { id: 2, metodoPago: 'transferencia', subtotal: 200, totalConIva: 232 },
    ] as any)
    vi.mocked(prisma.corteCaja.findUnique).mockResolvedValue(null)

    const res = await POST(postReq({ sucursalId: 1 }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.id).toBe(100)
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'CORTE_CREATED' })
    )
  })

  it('passes gastos to the transaction', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([
      { id: 1, metodoPago: 'efectivo', subtotal: 100, totalConIva: 116 },
    ] as any)
    vi.mocked(prisma.corteCaja.findUnique).mockResolvedValue(null)

    await POST(postReq({ sucursalId: 1, gastos: [{ descripcion: 'Papel', monto: 50 }] }))

    expect(mockTxGastoCajaCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ descripcion: 'Papel', monto: 50 }),
        ]),
      })
    )
  })
})

describe('GET /api/corte', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await GET(getReq())
    expect(res.status).toBe(401)
  })

  it('returns empty array when no sucursalId', async () => {
    vi.mocked(verifyToken).mockResolvedValue({ ...ADMIN_USER, sucursalId: null })
    const res = await GET(getReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual([])
  })

  it('returns 403 when cajero tries another branch', async () => {
    vi.mocked(verifyToken).mockResolvedValue(CAJERO_USER)
    const res = await GET(getReq({ sucursalId: '99' }))
    expect(res.status).toBe(403)
  })

  it('returns cortes list for valid user', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    const fakeCortes = [{ id: 1, fecha: '2025-07-01' }]
    vi.mocked(prisma.corteCaja.findMany).mockResolvedValue(fakeCortes as any)

    const res = await GET(getReq({ sucursalId: '1' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual(fakeCortes)
  })
})
