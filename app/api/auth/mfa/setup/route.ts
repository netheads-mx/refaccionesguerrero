import { NextResponse } from 'next/server'
import { requireAuth, AuthError } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { randomBytes } from 'crypto'

// Generate a base32-encoded secret for TOTP
function generateBase32Secret(): string {
  const bytes = randomBytes(20)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let result = ''
  for (let i = 0; i < bytes.length; i++) {
    result += alphabet[bytes[i] >> 3]
    result += alphabet[((bytes[i] & 0x07) << 2) | (bytes[i + 1] >> 6 || 0)]
    if (++i < bytes.length) {
      result += alphabet[(bytes[i] >> 1) & 0x1f]
      result += alphabet[((bytes[i] & 0x01) << 4) | (bytes[i + 1] >> 4 || 0)]
    }
    if (++i < bytes.length) {
      result += alphabet[((bytes[i] & 0x0f) << 1) | (bytes[i + 1] >> 7 || 0)]
      if (++i < bytes.length) {
        result += alphabet[(bytes[i] >> 2) & 0x1f]
        result += alphabet[((bytes[i] & 0x03) << 3)]
      }
    }
  }
  return result.substring(0, 32)
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth()

    const secret = generateBase32Secret()

    await prisma.usuario.update({
      where: { id: user.userId },
      data: { mfaSecret: secret, mfaEnabled: false }, // Not enabled until verified
    })

    // Build otpauth URI for QR code generation
    const issuer = encodeURIComponent('AutopartesGuerrero')
    const account = encodeURIComponent(user.email)
    const otpauthUri = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&digits=6&period=30`

    return NextResponse.json({ secret, otpauthUri })
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    return NextResponse.json({ error: 'Error al configurar MFA' }, { status: 500 })
  }
}
