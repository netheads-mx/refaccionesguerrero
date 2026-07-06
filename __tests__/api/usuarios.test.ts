import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    usuario: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
    },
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

vi.mock('bcryptjs', () => ({
  default: { hash: vi.fn(() => Promise.resolve('hashed-password')) },
}))

// ---------------------------------------------------------------------------
// Import AFTER mocks
// ---------------------------------------------------------------------------
import { POST } from '@/app/api/admin/usuarios/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/usuarios', {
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

const NON_ADMIN_USER = {
  userId: 2,
  email: 'cajero@test.com',
  nombre: 'Cajero',
  apellido: 'User',
  rol: 'cajero' as const,
  sucursalId: 10,
}

const VALID_BODY = {
  nombre: 'Juan',
  apellido: 'Perez',
  email: 'juan@test.com',
  password: 'securepass123',
  rol: 'cajero',
  sucursalId: 1,
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/admin/usuarios', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.error).toBe('No autorizado')
  })

  it('returns 401 when user is not administrador', async () => {
    vi.mocked(verifyToken).mockResolvedValue(NON_ADMIN_USER)

    const res = await POST(postReq(VALID_BODY))
    // The route's requireAdministrador returns null for non-admin, which triggers 401
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.error).toBe('No autorizado')
  })

  it('returns 400 when required fields are missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    // Missing nombre
    const res = await POST(postReq({ ...VALID_BODY, nombre: '' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toBe('Nombre requerido')
  })

  it('returns 400 when password is less than 8 characters', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, password: 'short' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('al menos 8 caracteres')
  })

  it('returns 400 when rol is not a valid enum value', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, rol: 'superadmin' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Rol inválido')
  })

  it('returns 400 when nombre exceeds 100 characters', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)

    const res = await POST(postReq({ ...VALID_BODY, nombre: 'A'.repeat(101) }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('no puede exceder 100 caracteres')
  })

  it('successfully creates a user with valid data', async () => {
    vi.mocked(verifyToken).mockResolvedValue(ADMIN_USER)
    // No duplicate
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue(null)
    // Created user
    const createdUser = {
      id: 42,
      nombre: 'Juan',
      apellido: 'Perez',
      email: 'juan@test.com',
      rol: 'cajero',
      activo: true,
      creadoEn: new Date(),
      sucursal: { id: 1, nombre: 'Sucursal Central' },
    }
    vi.mocked(prisma.usuario.create).mockResolvedValue(createdUser as any)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(201)
    const data = await res.json()
    expect(data.id).toBe(42)
    expect(data.email).toBe('juan@test.com')
  })
})
