import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { requireAuth, AuthError, signToken, COOKIE_NAME, generateRefreshToken } from '@/lib/auth'
import type { AuthPayload } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'
import { createHmac } from 'crypto'

// TOTP verification using HMAC-SHA1
function verifyTOTP(secret: string, code: string): boolean {
  const time = Math.floor(Date.now() / 1000 / 30)
  // Check current window and +/-1 window for clock skew
  for (const offset of [-1, 0, 1]) {
    const generated = generateTOTP(secret, time + offset)
    if (generated === code) return true
  }
  return false
}

function generateTOTP(base32Secret: string, counter: number): string {
  // Decode base32
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of base32Secret.toUpperCase()) {
    const val = alphabet.indexOf(char)
    if (val === -1) continue
    bits += val.toString(2).padStart(5, '0')
  }
  const bytes = Buffer.alloc(Math.floor(bits.length / 8))
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.substring(i * 8, (i + 1) * 8), 2)
  }

  // Counter to 8-byte buffer (big-endian)
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0)
  counterBuf.writeUInt32BE(counter & 0xffffffff, 4)

  // HMAC-SHA1
  const hmac = createHmac('sha1', bytes).update(counterBuf).digest()

  // Dynamic truncation
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)

  return (code % 1000000).toString().padStart(6, '0')
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { code, mfaToken } = body

    if (!code || typeof code !== 'string' || code.length !== 6) {
      return NextResponse.json({ error: 'Código inválido' }, { status: 400 })
    }

    // Case 1: Completing MFA setup (user is already authenticated)
    if (!mfaToken) {
      const user = await requireAuth()

      const dbUser = await prisma.usuario.findUnique({
        where: { id: user.userId },
        select: { mfaSecret: true },
      })

      if (!dbUser?.mfaSecret) {
        return NextResponse.json({ error: 'MFA no configurado' }, { status: 400 })
      }

      if (!verifyTOTP(dbUser.mfaSecret, code)) {
        return NextResponse.json({ error: 'Código incorrecto' }, { status: 400 })
      }

      await prisma.usuario.update({
        where: { id: user.userId },
        data: { mfaEnabled: true },
      })

      await audit({
        accion: 'MFA_ENABLED',
        actorId: user.userId,
        actorEmail: user.email,
        entidad: 'usuario',
        entidadId: user.userId,
        ip: getClientIp(request),
      })

      return NextResponse.json({ success: true, message: 'MFA habilitado' })
    }

    // Case 2: MFA verification during login (user has mfaToken from login response)
    const stored = await prisma.refreshToken.findUnique({
      where: { token: `mfa_${mfaToken}` },
      include: {
        usuario: {
          select: { id: true, email: true, nombre: true, apellido: true, rol: true, sucursalId: true, activo: true, mfaSecret: true },
        },
      },
    })

    if (!stored || stored.revocado || stored.expiraEn < new Date()) {
      if (stored) await prisma.refreshToken.update({ where: { id: stored.id }, data: { revocado: true } })
      return NextResponse.json({ error: 'Sesión MFA expirada, inicia sesión de nuevo' }, { status: 401 })
    }

    const user = stored.usuario
    if (!user.activo || !user.mfaSecret) {
      return NextResponse.json({ error: 'Usuario inactivo o MFA no configurado' }, { status: 401 })
    }

    if (!verifyTOTP(user.mfaSecret, code)) {
      return NextResponse.json({ error: 'Código incorrecto' }, { status: 400 })
    }

    // Revoke the MFA pending token
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revocado: true } })

    // Issue JWT + refresh token (same as normal login)
    const payload: AuthPayload = {
      userId: user.id,
      email: user.email,
      nombre: user.nombre,
      apellido: user.apellido,
      rol: user.rol as AuthPayload['rol'],
      sucursalId: user.sucursalId,
    }

    const token = await signToken(payload)
    const refreshTokenValue = generateRefreshToken()
    const refreshExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

    await prisma.refreshToken.create({
      data: { token: refreshTokenValue, usuarioId: user.id, expiraEn: refreshExpiry },
    })

    const cookieStore = await cookies()
    cookieStore.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 30 * 60,
      path: '/',
    })
    cookieStore.set('ag_refresh', refreshTokenValue, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60,
      path: '/',
    })

    await audit({
      accion: 'LOGIN_SUCCESS',
      actorId: user.id,
      actorEmail: user.email,
      ip: getClientIp(request),
      detalles: 'MFA verified',
    })

    return NextResponse.json({
      userId: user.id,
      nombre: user.nombre,
      apellido: user.apellido,
      email: user.email,
      rol: user.rol,
      sucursalId: user.sucursalId,
    })
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'Error de verificación' }, { status: 500 })
  }
}
