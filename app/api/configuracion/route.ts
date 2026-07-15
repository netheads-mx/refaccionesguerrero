import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const clave = request.nextUrl.searchParams.get('clave')
    if (!clave) {
      return NextResponse.json({ error: 'Parámetro "clave" requerido' }, { status: 400 })
    }

    const config = await prisma.configuracion.findUnique({ where: { clave } })
    return NextResponse.json({ valor: config?.valor ?? null })
  } catch {
    return NextResponse.json({ error: 'Error al obtener configuración' }, { status: 500 })
  }
}
