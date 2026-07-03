import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { COOKIE_NAME, verifyToken } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'

export async function POST(request: Request) {
  const cookieStore = await cookies()

  // Get user info for audit before clearing cookies
  const token = cookieStore.get(COOKIE_NAME)?.value
  const payload = token ? await verifyToken(token) : null

  // Revoke refresh token in DB if it exists
  const refreshToken = cookieStore.get('ag_refresh')?.value
  if (refreshToken) {
    try {
      const stored = await prisma.refreshToken.findUnique({ where: { token: refreshToken } })
      if (stored) {
        await prisma.refreshToken.update({ where: { id: stored.id }, data: { revocado: true } })
      }
    } catch {
      // Don't block logout if DB revocation fails
    }
    cookieStore.set('ag_refresh', '', { maxAge: 0, path: '/' })
  }

  cookieStore.delete(COOKIE_NAME)

  if (payload) {
    await audit({
      accion: 'LOGOUT',
      actorId: payload.userId,
      actorEmail: payload.email,
      ip: getClientIp(request),
    })
  }

  return NextResponse.json({ ok: true })
}
