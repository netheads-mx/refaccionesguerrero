import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// GET — list notifications for the current user
export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const soloNoLeidas = request.nextUrl.searchParams.get('noLeidas') === '1'

    const notificaciones = await prisma.notificacion.findMany({
      where: {
        usuarioId: user.userId,
        ...(soloNoLeidas ? { leida: false } : {}),
      },
      orderBy: { creadoEn: 'desc' },
      take: 50,
      include: {
        traspaso: {
          select: {
            id: true,
            estatus: true,
            cantidad: true,
            sucursalOrigen:  { select: { id: true, nombre: true } },
            sucursalDestino: { select: { id: true, nombre: true } },
            producto:        { select: { id: true, nombre: true, numeroSerie: true } },
          },
        },
      },
    })

    const noLeidas = soloNoLeidas
      ? notificaciones.length
      : await prisma.notificacion.count({ where: { usuarioId: user.userId, leida: false } })

    return NextResponse.json({ data: notificaciones, noLeidas })
  } catch (err) {
    console.error('[GET /api/notificaciones]', err)
    return NextResponse.json({ error: 'Error al obtener notificaciones' }, { status: 500 })
  }
}

// PATCH — mark notifications as read
export async function PATCH(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const body = await request.json()
    const { ids, todas } = body as { ids?: number[]; todas?: boolean }

    if (todas) {
      await prisma.notificacion.updateMany({
        where: { usuarioId: user.userId, leida: false },
        data: { leida: true },
      })
    } else if (ids && ids.length > 0) {
      await prisma.notificacion.updateMany({
        where: { id: { in: ids }, usuarioId: user.userId },
        data: { leida: true },
      })
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[PATCH /api/notificaciones]', err)
    return NextResponse.json({ error: 'Error al actualizar notificaciones' }, { status: 500 })
  }
}
