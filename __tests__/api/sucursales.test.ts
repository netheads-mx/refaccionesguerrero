import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    sucursal: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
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
import { GET, POST } from '@/app/api/admin/sucursales/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/sucursales', {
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

const MANAGER_USER = {
  userId: 2,
  email: 'manager@test.com',
  nombre: 'Manager',
  apellido: 'User',
  rol: 'manager' as const,
  sucursalId: 10,
}

const CAJERO_USER = {
  userId: 3,
  email: 'cajero@test.com',
  nombre: 'Cajero',
  apellido: 'User',
  rol: 'cajero' as const,
  sucursalId: 10,
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/admin/sucursales', () => {
  it('returns 401 for unauthenticated users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns 401 for cajero users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(CAJERO_USER)

    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('returns sucursales for admin users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    const fakeSucursales = [{ id: 1, nombre: 'Central', direccion: 'Calle 1' }]
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue(fakeSucursales as any)

    const res = await GET()
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toHaveLength(1)
    expect(data[0].nombre).toBe('Central')
  })

  it('returns sucursales for manager users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(MANAGER_USER)
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([])

    const res = await GET()
    expect(res.status).toBe(200)
  })
})

describe('POST /api/admin/sucursales', () => {
  it('returns 401 for unauthenticated users', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await POST(postReq({ nombre: 'Test', direccion: 'Addr' }))
    expect(res.status).toBe(401)
  })

  it('returns 403 for manager users (only admin can create)', async () => {
    vi.mocked(verifyToken).mockResolvedValue(MANAGER_USER)

    const res = await POST(postReq({ nombre: 'Test', direccion: 'Addr' }))
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.error).toContain('administrador')
  })

  it('returns 400 when nombre is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ nombre: '', direccion: 'Addr' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Nombre requerido')
  })

  it('returns 400 when direccion is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ nombre: 'Test', direccion: '' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Dirección requerida')
  })

  it('returns 409 when sucursal with same name exists', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ id: 1 } as any)

    const res = await POST(postReq({ nombre: 'Central', direccion: 'Addr' }))
    expect(res.status).toBe(409)
    const data = await res.json()
    expect(data.error).toContain('Ya existe')
  })

  it('creates sucursal successfully with valid data', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      id: 5,
      nombre: 'Nueva',
      direccion: 'Calle 99',
    } as any)

    const res = await POST(postReq({ nombre: 'Nueva', direccion: 'Calle 99' }))
    expect(res.status).toBe(201)
    const data = await res.json()
    expect(data.id).toBe(5)
    expect(data.nombre).toBe('Nueva')
  })
})
