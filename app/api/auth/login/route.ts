import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { signToken, COOKIE_NAME, generateRefreshToken } from '@/lib/auth'
import { audit, getClientIp } from '@/lib/audit'
import { logger } from '@/lib/logger'
import rateLimit from '@/lib/rate-limit'

const loginLimiter = rateLimit({ interval: 60 * 1000, uniqueTokenPerInterval: 500 })

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for') ?? request.headers.get('x-real-ip') ?? 'unknown'
    const { success } = loginLimiter.check(5, ip)
    if (!success) {
      return NextResponse.json({ error: 'Demasiados intentos. Intenta de nuevo en un minuto.' }, { status: 429 })
    }

    const { email, password } = await request.json()

    if (!email || !password) {
      return NextResponse.json({ error: 'Email y contraseña requeridos' }, { status: 400 })
    }

    const user = await prisma.usuario.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        nombre: true,
        apellido: true,
        password: true,
        rol: true,
        sucursalId: true,
        activo: true,
        mfaEnabled: true,
      },
    })

    if (!user || !user.activo || !(await bcrypt.compare(password, user.password))) {
      await audit({ accion: 'LOGIN_FAILED', actorEmail: email, ip: getClientIp(request) })
      return NextResponse.json({ error: 'Credenciales inválidas' }, { status: 401 })
    }

    // MFA check: if user has MFA enabled, return a pending token instead of logging in
    if (user.mfaEnabled) {
      const mfaPendingToken = generateRefreshToken()
      await prisma.refreshToken.create({
        data: {
          token: `mfa_${mfaPendingToken}`,
          usuarioId: user.id,
          expiraEn: new Date(Date.now() + 5 * 60 * 1000),
        },
      })
      return NextResponse.json({ mfaRequired: true, mfaToken: mfaPendingToken })
    }

    const token = await signToken({
      userId: user.id,
      email: user.email,
      nombre: user.nombre,
      apellido: user.apellido,
      rol: user.rol,
      sucursalId: user.sucursalId,
    })

    // Generate and store refresh token
    const refreshToken = generateRefreshToken()
    const refreshExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days

    await prisma.refreshToken.create({
      data: {
        token: refreshToken,
        usuarioId: user.id,
        expiraEn: refreshExpiry,
      },
    })

    const cookieStore = await cookies()
    cookieStore.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 30 * 60, // 30 min (matches JWT expiry)
      path: '/',
    })
    cookieStore.set('ag_refresh', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60, // 7 days
      path: '/',
    })

    await audit({ accion: 'LOGIN_SUCCESS', actorId: user.id, actorEmail: user.email, ip: getClientIp(request) })

    return NextResponse.json({ rol: user.rol, nombre: user.nombre })
  } catch (err) {
    logger.error('Login error', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
