import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    inventarioSucursal: { findUnique: vi.fn() },
    traspaso: { findFirst: vi.fn(), create: vi.fn() },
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
import { POST } from '@/app/api/traspasos/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit } from '@/lib/audit'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/traspasos', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

const VALID_USER = {
  userId: 1,
  email: 'cajero@test.com',
  nombre: 'Cajero',
  apellido: 'User',
  rol: 'cajero' as const,
  sucursalId: 10,
}

const NO_BRANCH_USER = {
  userId: 2,
  email: 'admin@test.com',
  nombre: 'Admin',
  apellido: 'User',
  rol: 'administrador' as const,
  sucursalId: null,
}

const VALID_BODY = {
  productoId: 1,
  sucursalOrigenId: 5,
  cantidad: 2,
  nota: 'Necesito stock',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
})

describe('POST /api/traspasos', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(401)
  })

  it('returns 400 when user has no assigned branch', async () => {
    vi.mocked(verifyToken).mockResolvedValue(NO_BRANCH_USER)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('sucursal asignada')
  })

  it('returns 400 when productoId is missing', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(postReq({ sucursalOrigenId: 5 }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('requeridos')
  })

  it('returns 400 when transferring to the same branch', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(postReq({ productoId: 1, sucursalOrigenId: 10 }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('misma sucursal')
  })

  it('returns 400 when cantidad is less than 1', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await POST(postReq({ ...VALID_BODY, cantidad: 0 }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('al menos 1')
  })

  it('returns 422 when origin branch has insufficient stock', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.inventarioSucursal.findUnique).mockResolvedValue({
      stock: 1,
    } as any)

    const res = await POST(postReq(VALID_BODY)) // cantidad: 2
    expect(res.status).toBe(422)
    const data = await res.json()
    expect(data.error).toContain('Stock insuficiente')
  })

  it('returns 422 when no inventory record exists at origin', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.inventarioSucursal.findUnique).mockResolvedValue(null)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(422)
  })

  it('returns 409 when a pending transfer already exists', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.inventarioSucursal.findUnique).mockResolvedValue({ stock: 100 } as any)
    vi.mocked(prisma.traspaso.findFirst).mockResolvedValue({ id: 99 } as any)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(409)
    const data = await res.json()
    expect(data.error).toContain('solicitud pendiente')
  })

  it('creates transfer successfully with valid data', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.inventarioSucursal.findUnique).mockResolvedValue({ stock: 100 } as any)
    vi.mocked(prisma.traspaso.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.traspaso.create).mockResolvedValue({ id: 77 } as any)

    const res = await POST(postReq(VALID_BODY))
    expect(res.status).toBe(201)
    const data = await res.json()
    expect(data.id).toBe(77)
  })

  it('audits the transfer request', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.inventarioSucursal.findUnique).mockResolvedValue({ stock: 100 } as any)
    vi.mocked(prisma.traspaso.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.traspaso.create).mockResolvedValue({ id: 77 } as any)

    await POST(postReq(VALID_BODY))

    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'TRASPASO_REQUESTED',
        actorId: 1,
        entidadId: 77,
      }),
    )
  })
})
