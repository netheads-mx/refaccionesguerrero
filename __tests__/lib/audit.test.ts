import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    auditLog: {
      create: vi.fn(),
    },
  },
}))

import { audit, getClientIp } from '@/lib/audit'
import { prisma } from '@/lib/prisma'

const mockCreate = prisma.auditLog.create as ReturnType<typeof vi.fn>

describe('audit', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockCreate.mockReset()
    mockCreate.mockResolvedValue({})
  })

  it('calls prisma.auditLog.create with correct data', async () => {
    await audit({
      accion: 'LOGIN_SUCCESS',
      actorId: 1,
      actorEmail: 'user@example.com',
      entidad: 'usuario',
      entidadId: '42',
      ip: '127.0.0.1',
      detalles: 'Logged in',
    })

    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        accion: 'LOGIN_SUCCESS',
        actorId: 1,
        actorEmail: 'user@example.com',
        entidad: 'usuario',
        entidadId: '42',
        ip: '127.0.0.1',
        detalles: 'Logged in',
      },
    })
  })

  it('converts numeric entidadId to string', async () => {
    await audit({
      accion: 'SALE_CREATED',
      entidadId: 99,
    })

    expect(mockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entidadId: '99',
      }),
    })
  })

  it('handles null/undefined optional fields', async () => {
    await audit({
      accion: 'LOGOUT',
    })

    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        accion: 'LOGOUT',
        actorId: null,
        actorEmail: null,
        entidad: null,
        entidadId: null,
        ip: null,
        detalles: null,
      },
    })
  })

  it('does not throw when prisma.create fails (swallows errors)', async () => {
    mockCreate.mockRejectedValue(new Error('DB connection failed'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      audit({ accion: 'LOGIN_FAILED' })
    ).resolves.toBeUndefined()

    expect(errorSpy).toHaveBeenCalledWith('[AUDIT] Failed to write audit log')
    errorSpy.mockRestore()
  })
})

describe('getClientIp', () => {
  const mockRequest = (headers: Record<string, string>) =>
    new Request('http://localhost', { headers })

  it('extracts IP from x-forwarded-for header', () => {
    const req = mockRequest({ 'x-forwarded-for': '192.168.1.1' })
    expect(getClientIp(req)).toBe('192.168.1.1')
  })

  it('extracts IP from x-real-ip header', () => {
    const req = mockRequest({ 'x-real-ip': '10.0.0.1' })
    expect(getClientIp(req)).toBe('10.0.0.1')
  })

  it('returns first IP when x-forwarded-for has multiple IPs', () => {
    const req = mockRequest({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3' })
    expect(getClientIp(req)).toBe('1.1.1.1')
  })

  it('returns null when no IP headers present', () => {
    const req = mockRequest({})
    expect(getClientIp(req)).toBeNull()
  })
})
