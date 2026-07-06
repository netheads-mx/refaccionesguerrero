import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    producto: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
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
// Import AFTER mocks
// ---------------------------------------------------------------------------
import { GET, POST } from '@/app/api/admin/productos/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getReq(params?: Record<string, string>) {
  const url = new URL('http://localhost/api/admin/productos')
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  return new NextRequest(url)
}

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/productos', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

const ADMIN_USER = {
  userId: 1,
  email: 'admin@test.com',
  nombre: 'Admin',
  apellido: 'User',
  rol: 'administrador' as const,
  sucursalId: null,
}

const CAJERO_USER = {
  userId: 2,
  email: 'cajero@test.com',
  nombre: 'Cajero',
  apellido: 'User',
  rol: 'cajero' as const,
  sucursalId: 10,
}

const VALID_BODY = {
  numeroSerie: 'ABC-123',
  nombre: 'Widget',
  marca: 'Acme',
  modelo: 'X1',
  color: 'Rojo',
  precioUnitario: 100,
  inventario: [{ sucursalId: 1, stock: 10 }],
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/admin/productos', () => {
  it('returns 401 for unauthenticated users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await GET(getReq())
    expect(res.status).toBe(401)
  })

  it('returns 401 for cajero users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(CAJERO_USER)

    const res = await GET(getReq())
    expect(res.status).toBe(401)
  })

  it('returns paginated product list for admin', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.producto.count).mockResolvedValue(1)
    vi.mocked(prisma.producto.findMany).mockResolvedValue([])

    const res = await GET(getReq())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toHaveProperty('total')
    expect(data).toHaveProperty('page')
    expect(data).toHaveProperty('limit')
    expect(data).toHaveProperty('totalPages')
  })

  it('uses default limit of 20 when not specified', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.producto.count).mockResolvedValue(0)
    vi.mocked(prisma.producto.findMany).mockResolvedValue([])

    await GET(getReq())

    expect(prisma.producto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 20 }),
    )
  })

  it('respects valid limit parameter', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.producto.count).mockResolvedValue(0)
    vi.mocked(prisma.producto.findMany).mockResolvedValue([])

    await GET(getReq({ limit: '50' }))

    expect(prisma.producto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 50 }),
    )
  })

  it('falls back to 20 for invalid limit values', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.producto.count).mockResolvedValue(0)
    vi.mocked(prisma.producto.findMany).mockResolvedValue([])

    await GET(getReq({ limit: '999' }))

    expect(prisma.producto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 20 }),
    )
  })
})

describe('POST /api/admin/productos', () => {
  it('returns 401 for unauthenticated users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(401)
  })

  it('returns 400 when numeroSerie is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, numeroSerie: '' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Número de serie requerido')
  })

  it('returns 400 when nombre is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, nombre: '' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Nombre requerido')
  })

  it('returns 400 when precioUnitario is negative', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, precioUnitario: -5 }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Precio inválido')
  })

  it('returns 400 when inventario is empty', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, inventario: [] }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('al menos una sucursal')
  })

  it('returns 409 when product with same serial already exists', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.producto.findUnique).mockResolvedValue({ id: 1 } as any)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(409)
    const data = await res.json()
    expect(data.error).toContain('número de serie')
  })

  it('creates product successfully with valid data', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.producto.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.producto.create).mockResolvedValue({ id: 42, nombre: 'Widget' } as any)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(201)
    const data = await res.json()
    expect(data.id).toBe(42)
  })
})
