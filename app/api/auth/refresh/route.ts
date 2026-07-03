import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/prisma'
import { signToken, COOKIE_NAME, generateRefreshToken } from '@/lib/auth'
import type { AuthPayload } from '@/lib/auth'

export async function POST() {
  const cookieStore = await cookies()
  const refreshToken = cookieStore.get('ag_refresh')?.value
  if (!refreshToken) {
    return NextResponse.json({ error: 'No refresh token' }, { status: 401 })
  }

  const stored = await prisma.refreshToken.findUnique({
    where: { token: refreshToken },
    include: {
      usuario: {
        select: { id: true, email: true, nombre: true, apellido: true, rol: true, sucursalId: true, activo: true },
      },
    },
  })

  if (!stored || stored.revocado || stored.expiraEn < new Date() || !stored.usuario.activo) {
    // Revoke if found but invalid
    if (stored) await prisma.refreshToken.update({ where: { id: stored.id }, data: { revocado: true } })
    cookieStore.set('ag_refresh', '', { maxAge: 0, path: '/' })
    cookieStore.set(COOKIE_NAME, '', { maxAge: 0, path: '/' })
    return NextResponse.json({ error: 'Token inválido' }, { status: 401 })
  }

  const user = stored.usuario
  const payload: AuthPayload = {
    userId: user.id,
    email: user.email,
    nombre: user.nombre,
    apellido: user.apellido,
    rol: user.rol as AuthPayload['rol'],
    sucursalId: user.sucursalId,
  }

  // Issue new JWT
  const newToken = await signToken(payload)
  cookieStore.set(COOKIE_NAME, newToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 30 * 60, // 30 min
    path: '/',
  })

  // Rotate refresh token
  const newRefreshToken = generateRefreshToken()
  await prisma.$transaction([
    prisma.refreshToken.update({ where: { id: stored.id }, data: { revocado: true } }),
    prisma.refreshToken.create({
      data: {
        token: newRefreshToken,
        usuarioId: user.id,
        expiraEn: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    }),
  ])

  cookieStore.set('ag_refresh', newRefreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60,
    path: '/',
  })

  return NextResponse.json({ success: true })
}
