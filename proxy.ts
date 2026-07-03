import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { jwtVerify } from 'jose'
import { COOKIE_NAME } from '@/lib/auth'

const secret = new TextEncoder().encode(process.env.JWT_SECRET!)

const PUBLIC_API_ROUTES = [
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/refresh',
]

function isPublicApiRoute(pathname: string): boolean {
  if (PUBLIC_API_ROUTES.includes(pathname)) return true
  if (pathname.startsWith('/api/auth/mfa/')) return true
  return false
}

function setSecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('X-XSS-Protection', '1; mode=block')
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  response.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
  )
  response.headers.set('X-Max-Body-Size', '1048576')
  return response
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const token = request.cookies.get(COOKIE_NAME)?.value
  const isApiRoute = pathname.startsWith('/api/')

  // Public/semi-public API routes: skip auth, still apply security headers
  if (isApiRoute && isPublicApiRoute(pathname)) {
    return setSecurityHeaders(NextResponse.next())
  }

  // API routes without a valid token get a 401 JSON response
  if (isApiRoute && !token) {
    return setSecurityHeaders(
      NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    )
  }

  // Page routes without a token redirect to login
  if (!token) {
    return setSecurityHeaders(NextResponse.redirect(new URL('/login', request.url)))
  }

  try {
    const { payload } = await jwtVerify(token, secret)
    const rol = payload.rol as string

    // For API routes, the token is valid — let individual handlers do role checks
    if (isApiRoute) {
      return setSecurityHeaders(NextResponse.next())
    }

    if (pathname.startsWith('/admin')) {
      if (rol !== 'administrador' && rol !== 'manager') {
        return setSecurityHeaders(NextResponse.redirect(new URL('/caja', request.url)))
      }
    }

    if (pathname.startsWith('/caja')) {
      if (!['administrador', 'manager', 'cajero'].includes(rol)) {
        return setSecurityHeaders(NextResponse.redirect(new URL('/login', request.url)))
      }
    }

    const response = NextResponse.next()
    return setSecurityHeaders(response)
  } catch {
    // Invalid token on API routes returns 401 JSON
    if (isApiRoute) {
      return setSecurityHeaders(
        NextResponse.json({ error: 'Token invalido' }, { status: 401 })
      )
    }
    return setSecurityHeaders(NextResponse.redirect(new URL('/login', request.url)))
  }
}

export const config = {
  matcher: ['/admin/:path*', '/caja/:path*', '/api/:path*'],
}
