import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET() {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user || user.rol === 'cajero') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const configs = await prisma.configuracion.findMany({ orderBy: { clave: 'asc' } })
    return NextResponse.json({ data: configs })
  } catch {
    return NextResponse.json({ error: 'Error al obtener configuración' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user || user.rol !== 'administrador') {
      return NextResponse.json({ error: 'Solo administradores pueden modificar la configuración' }, { status: 403 })
    }

    const { clave, valor } = (await request.json()) as { clave: string; valor: string }

    if (!clave || valor === undefined || valor === null) {
      return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 })
    }

    // Validate specific keys
    if (clave === 'max_descuento_porcentaje') {
      const num = parseFloat(valor)
      if (isNaN(num) || num < 0 || num > 100) {
        return NextResponse.json({ error: 'El porcentaje debe estar entre 0 y 100' }, { status: 400 })
      }
    }

    const updated = await prisma.configuracion.upsert({
      where: { clave },
      update: { valor },
      create: { clave, valor },
    })

    return NextResponse.json({ data: updated })
  } catch {
    return NextResponse.json({ error: 'Error al actualizar configuración' }, { status: 500 })
  }
}
