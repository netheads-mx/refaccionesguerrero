import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Mock jose
vi.mock('jose', () => ({
  jwtVerify: vi.fn(),
}))

// Mock auth
vi.mock('@/lib/auth', () => ({
  COOKIE_NAME: 'ag_token',
}))

import { proxy, config } from '@/proxy'
import { jwtVerify } from 'jose'

const mockJwtVerify = vi.mocked(jwtVerify)

const makeReq = (path: string, token?: string) => {
  const url = `http://localhost${path}`
  const req = new NextRequest(url)
  if (token) {
    req.cookies.set('ag_token', token)
  }
  return req
}

const SECURITY_HEADERS = [
  'X-Content-Type-Options',
  'X-Frame-Options',
  'Referrer-Policy',
  'X-XSS-Protection',
  'Permissions-Policy',
  'Content-Security-Policy',
  'X-Max-Body-Size',
]

beforeEach(() => {
  vi.clearAllMocks()
})

describe('proxy (middleware)', () => {
  describe('public API routes', () => {
    it.each([
      '/api/auth/login',
      '/api/auth/logout',
      '/api/auth/refresh',
      '/api/auth/mfa/verify',
      '/api/auth/mfa/setup',
    ])('passes through %s without auth check', async (path) => {
      const res = await proxy(makeReq(path))
      expect(res.status).toBe(200)
      expect(mockJwtVerify).not.toHaveBeenCalled()
    })
  })

  describe('non-public API routes', () => {
    it('returns 401 JSON when no token is present', async () => {
      const res = await proxy(makeReq('/api/productos'))
      expect(res.status).toBe(401)
      const body = await res.json()
      expect(body.error).toBe('No autorizado')
    })

    it('passes through with a valid token', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'administrador' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/api/productos', 'valid-token'))
      expect(res.status).toBe(200)
      expect(mockJwtVerify).toHaveBeenCalled()
    })

    it('returns 401 JSON with an invalid token', async () => {
      mockJwtVerify.mockRejectedValue(new Error('invalid'))

      const res = await proxy(makeReq('/api/productos', 'bad-token'))
      expect(res.status).toBe(401)
      const body = await res.json()
      expect(body.error).toBe('Token invalido')
    })
  })

  describe('page routes', () => {
    it('redirects to /login when no token is present on /admin', async () => {
      const res = await proxy(makeReq('/admin/dashboard'))
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/login')
    })

    it('redirects cajero role to /caja on /admin routes', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'cajero' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/admin/dashboard', 'cajero-token'))
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/caja')
    })

    it('allows administrador role on /admin routes', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'administrador' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/admin/dashboard', 'admin-token'))
      expect(res.status).toBe(200)
    })

    it('allows manager role on /admin routes', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'manager' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/admin/productos', 'manager-token'))
      expect(res.status).toBe(200)
    })

    it('allows cajero role on /caja routes', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'cajero' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/caja/ventas', 'cajero-token'))
      expect(res.status).toBe(200)
    })

    it('allows administrador role on /caja routes', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'administrador' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/caja/ventas', 'admin-token'))
      expect(res.status).toBe(200)
    })

    it('redirects unknown role to /login on /caja routes', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'unknown' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/caja/ventas', 'bad-role-token'))
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/login')
    })

    it('redirects to /login when token is invalid on page routes', async () => {
      mockJwtVerify.mockRejectedValue(new Error('expired'))

      const res = await proxy(makeReq('/admin/dashboard', 'expired-token'))
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/login')
    })
  })

  describe('security headers', () => {
    it('includes all security headers on public API routes', async () => {
      const res = await proxy(makeReq('/api/auth/login'))
      for (const header of SECURITY_HEADERS) {
        expect(res.headers.has(header), `Missing header: ${header}`).toBe(true)
      }
    })

    it('includes all security headers on protected API routes (401)', async () => {
      const res = await proxy(makeReq('/api/productos'))
      for (const header of SECURITY_HEADERS) {
        expect(res.headers.has(header), `Missing header: ${header}`).toBe(true)
      }
    })

    it('includes all security headers on valid authenticated requests', async () => {
      mockJwtVerify.mockResolvedValue({
        payload: { rol: 'administrador' },
        protectedHeader: { alg: 'HS256' },
      } as any)

      const res = await proxy(makeReq('/admin/dashboard', 'valid-token'))
      for (const header of SECURITY_HEADERS) {
        expect(res.headers.has(header), `Missing header: ${header}`).toBe(true)
      }
    })

    it('sets X-Content-Type-Options to nosniff', async () => {
      const res = await proxy(makeReq('/api/auth/login'))
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    })

    it('sets X-Frame-Options to DENY', async () => {
      const res = await proxy(makeReq('/api/auth/login'))
      expect(res.headers.get('X-Frame-Options')).toBe('DENY')
    })

    it('sets Content-Security-Policy with frame-ancestors none', async () => {
      const res = await proxy(makeReq('/api/auth/login'))
      expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'")
    })
  })

  describe('config', () => {
    it('matcher includes admin, caja, and api paths', () => {
      expect(config.matcher).toContain('/admin/:path*')
      expect(config.matcher).toContain('/caja/:path*')
      expect(config.matcher).toContain('/api/:path*')
    })
  })
})
