import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks – must be declared before importing the route module
// ---------------------------------------------------------------------------

const mockFindMany = vi.fn()
const mockVentaFindMany = vi.fn()

// The transaction callback receives a `tx` object. We build one per-call so
// each test can configure its own behaviour.
const mockTxProductoFindMany = vi.fn()
const mockTxInventarioFindUnique = vi.fn()
const mockTxInventarioUpdate = vi.fn()
const mockTxVentaCreate = vi.fn()

vi.mock('@/lib/prisma', () => ({
  prisma: {
    venta: { findMany: vi.fn() },
    $transaction: vi.fn((fn: any) =>
      fn({
        producto: { findMany: mockTxProductoFindMany },
        inventarioSucursal: {
          findUnique: mockTxInventarioFindUnique,
          update: mockTxInventarioUpdate,
        },
        venta: { create: mockTxVentaCreate },
      }),
    ),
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
// Import the route AFTER mocks are in place
// ---------------------------------------------------------------------------
import { POST, GET } from '@/app/api/ventas/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/ventas', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

function getReq() {
  return new NextRequest('http://localhost/api/ventas')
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

describe('POST /api/ventas', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await POST(postReq({ items: [{ productoId: 1, cantidad: 1 }], metodoPago: 'efectivo' }))
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.error).toBe('No autorizado')
  })

  it('returns 400 when items array is empty', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(postReq({ items: [], metodoPago: 'efectivo' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toBe('Datos incompletos')
  })

  it('returns 400 when metodoPago is invalid', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(
      postReq({ items: [{ productoId: 1, cantidad: 1 }], metodoPago: 'bitcoin' }),
    )
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Método de pago inválido')
  })

  it('returns 400 when cantidad is negative or zero', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(
      postReq({ items: [{ productoId: 1, cantidad: 0 }], metodoPago: 'efectivo' }),
    )
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('cantidad debe ser un entero positivo')
  })

  it('returns 400 when cantidad is not an integer', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(
      postReq({ items: [{ productoId: 1, cantidad: 1.5 }], metodoPago: 'efectivo' }),
    )
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('cantidad debe ser un entero positivo')
  })

  it('successfully creates a sale with valid data (prices from DB)', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    // DB products – the DB price (250) differs from what the client might send
    mockTxProductoFindMany.mockResolvedValue([
      { id: 1, precioUnitario: 250, nombre: 'Widget' },
    ])

    // Stock check
    mockTxInventarioFindUnique.mockResolvedValue({ stock: 10 })

    // Sale creation
    const createdVenta = { id: 99, totalConIva: 500 }
    mockTxVentaCreate.mockResolvedValue(createdVenta)

    const res = await POST(
      postReq({
        items: [{ productoId: 1, nombre: 'Widget', precioUnitario: 999, cantidad: 2 }],
        metodoPago: 'efectivo',
      }),
    )

    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.id).toBe(99)

    // Verify the sale was created using DB price (250), not client-supplied 999
    expect(mockTxVentaCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subtotal: 500, // 250 * 2
        }),
      }),
    )
  })
})

describe('GET /api/ventas', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await GET()
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.error).toBe('No autorizado')
  })

  it('returns sales filtered by branch for cajero users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    const res = await GET()
    expect(res.status).toBe(200)

    // Verify that findMany was called with a where clause filtering by sucursalId
    expect(prisma.venta.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sucursalId: 10 },
      }),
    )
  })

  it('returns all sales for admin users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.venta.findMany).mockResolvedValue([])

    const res = await GET()
    expect(res.status).toBe(200)

    // Admin should see all sales – empty where clause
    expect(prisma.venta.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
      }),
    )
  })
})
