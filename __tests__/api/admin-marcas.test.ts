import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    marcaAuto: {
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
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { GET, POST } from '@/app/api/admin/autos/marcas/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN_USER = { userId: 1, email: 'admin@test.com', nombre: 'Admin', apellido: 'Test', rol: 'administrador' as const, sucursalId: null }
const CAJERO_USER = { userId: 2, email: 'cajero@test.com', nombre: 'Cajero', apellido: 'Test', rol: 'cajero' as const, sucursalId: 1 }

function getReq() {
  return new NextRequest('http://localhost/api/admin/autos/marcas')
}

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/autos/marcas', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => vi.clearAllMocks())

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /api/admin/autos/marcas', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns 401 for cajero role', async () => {
    vi.mocked(verifyToken).mockResolvedValue(CAJERO_USER)
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns marcas for admin user', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    const fakeMarcas = [{ id: 1, nombre: 'Toyota', _count: { modelos: 3 } }]
    vi.mocked(prisma.marcaAuto.findMany).mockResolvedValue(fakeMarcas as any)

    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual(fakeMarcas)
    expect(prisma.marcaAuto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { nombre: 'asc' } })
    )
  })
})

describe('POST /api/admin/autos/marcas', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await POST(postReq({ nombre: 'Honda' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 when nombre is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    const res = await POST(postReq({ nombre: '' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain('Nombre requerido')
  })

  it('returns 409 when marca already exists', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.marcaAuto.findUnique).mockResolvedValue({ id: 1, nombre: 'Honda' } as any)

    const res = await POST(postReq({ nombre: 'Honda' }))
    expect(res.status).toBe(409)
  })

  it('creates marca and returns 201', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.marcaAuto.findUnique).mockResolvedValue(null)
    const created = { id: 1, nombre: 'Honda', pais: null }
    vi.mocked(prisma.marcaAuto.create).mockResolvedValue(created as any)

    const res = await POST(postReq({ nombre: 'Honda' }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.nombre).toBe('Honda')
  })

  it('trims nombre and passes pais', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.marcaAuto.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.marcaAuto.create).mockResolvedValue({ id: 2, nombre: 'BMW', pais: 'Alemania' } as any)

    await POST(postReq({ nombre: '  BMW  ', pais: 'Alemania' }))
    expect(prisma.marcaAuto.create).toHaveBeenCalledWith({
      data: { nombre: 'BMW', pais: 'Alemania' },
    })
  })
})
