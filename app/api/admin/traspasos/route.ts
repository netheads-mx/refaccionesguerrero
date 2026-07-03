import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user || user.rol !== 'administrador') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const { searchParams } = request.nextUrl
    const page    = Math.max(1, Number(searchParams.get('page') ?? 1))
    const limit   = Math.min(100, Math.max(1, Number(searchParams.get('limit') ?? 20)))
    const estatus = searchParams.get('estatus') || undefined

    const where = estatus ? { estatus: estatus as 'pendiente' | 'aprobado' | 'completado' | 'rechazado' } : {}

    const [data, total] = await Promise.all([
      prisma.traspaso.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { creadoEn: 'desc' },
        include: {
          producto:        { select: { id: true, nombre: true, numeroSerie: true, marca: true, modelo: true } },
          sucursalOrigen:  { select: { id: true, nombre: true } },
          sucursalDestino: { select: { id: true, nombre: true } },
          solicitadoPor:   { select: { id: true, nombre: true, apellido: true } },
          aprobadoPor:     { select: { id: true, nombre: true, apellido: true } },
        },
      }),
      prisma.traspaso.count({ where }),
    ])

    return NextResponse.json({ data, total, totalPages: Math.ceil(total / limit) })
  } catch (err) {
    console.error('[GET /api/admin/traspasos]', err)
    return NextResponse.json({ error: 'Error al obtener traspasos' }, { status: 500 })
  }
}
