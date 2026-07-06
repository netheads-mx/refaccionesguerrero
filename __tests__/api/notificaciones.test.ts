import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/prisma', () => ({
  prisma: {
    notificacion: {
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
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
import { GET, PATCH } from '@/app/api/notificaciones/route'
import { verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_USER = { userId: 1, email: 'user@test.com', nombre: 'User', apellido: 'Test', rol: 'cajero' as const, sucursalId: 1 }

function getReq(params?: Record<string, string>) {
  const url = new URL('http://localhost/api/notificaciones')
  if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  return new NextRequest(url)
}

function patchReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/notificaciones', {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => vi.clearAllMocks())

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /api/notificaciones', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await GET(getReq())
    expect(res.status).toBe(401)
  })

  it('returns notifications and unread count', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    const fakeNotifs = [{ id: 1, leida: false }, { id: 2, leida: true }]
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue(fakeNotifs as any)
    vi.mocked(prisma.notificacion.count).mockResolvedValue(1)

    const res = await GET(getReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data).toHaveLength(2)
    expect(body.noLeidas).toBe(1)
  })

  it('filters unread only when noLeidas=1', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    const unreadOnly = [{ id: 1, leida: false }]
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue(unreadOnly as any)

    const res = await GET(getReq({ noLeidas: '1' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    // When filtering by noLeidas, count equals the returned list length
    expect(body.noLeidas).toBe(1)
    expect(prisma.notificacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ leida: false }),
      })
    )
  })

  it('scopes to current user', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([])
    vi.mocked(prisma.notificacion.count).mockResolvedValue(0)

    await GET(getReq())

    expect(prisma.notificacion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ usuarioId: 1 }),
      })
    )
  })
})

describe('PATCH /api/notificaciones', () => {
  it('returns 401 when not authenticated', async () => {
    vi.mocked(verifyToken).mockResolvedValue(null)
    const res = await PATCH(patchReq({ todas: true }))
    expect(res.status).toBe(401)
  })

  it('marks all as read when todas=true', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.notificacion.updateMany).mockResolvedValue({ count: 3 } as any)

    const res = await PATCH(patchReq({ todas: true }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(prisma.notificacion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ usuarioId: 1, leida: false }),
        data: { leida: true },
      })
    )
  })

  it('marks specific ids as read', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)
    vi.mocked(prisma.notificacion.updateMany).mockResolvedValue({ count: 2 } as any)

    const res = await PATCH(patchReq({ ids: [10, 20] }))
    expect(res.status).toBe(200)
    expect(prisma.notificacion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: [10, 20] }, usuarioId: 1 }),
        data: { leida: true },
      })
    )
  })

  it('does nothing with empty ids array', async () => {
    vi.mocked(verifyToken).mockResolvedValue(VALID_USER)

    const res = await PATCH(patchReq({ ids: [] }))
    expect(res.status).toBe(200)
    expect(prisma.notificacion.updateMany).not.toHaveBeenCalled()
  })
})
