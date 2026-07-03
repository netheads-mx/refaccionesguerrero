import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value

  if (!token) return NextResponse.json(null, { status: 401 })

  const payload = await verifyToken(token)
  if (!payload) return NextResponse.json(null, { status: 401 })

  // Verify the user is still active in the database
  const dbUser = await prisma.usuario.findUnique({
    where: { id: payload.userId },
    select: { activo: true },
  })
  if (!dbUser?.activo) {
    // Clear the auth cookie so the deactivated user is fully logged out
    const response = NextResponse.json(null, { status: 401 })
    response.cookies.set(COOKIE_NAME, '', { maxAge: 0, path: '/' })
    return response
  }

  return NextResponse.json(payload)
}
