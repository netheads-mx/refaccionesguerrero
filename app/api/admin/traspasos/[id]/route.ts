import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'
import { logger } from '@/lib/logger'

// PATCH — admin approves or rejects a transfer
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user || user.rol !== 'administrador') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const { id } = await params
    const traspasoId = Number(id)
    const body = await request.json()
    const { estatus } = body as { estatus: 'aprobado' | 'rechazado' }

    if (!['aprobado', 'rechazado'].includes(estatus)) {
      return NextResponse.json({ error: 'Estatus inválido' }, { status: 400 })
    }

    const traspaso = await prisma.traspaso.findUnique({ where: { id: traspasoId } })
    if (!traspaso) return NextResponse.json({ error: 'Traspaso no encontrado' }, { status: 404 })
    if (traspaso.estatus !== 'pendiente') {
      return NextResponse.json({ error: 'Este traspaso ya fue procesado' }, { status: 409 })
    }

    if (estatus === 'aprobado') {
      // Approve: update status and notify origin-branch cashiers to prepare the product.
      // Inventory will move only when the origin cashier confirms completion.
      await prisma.traspaso.update({
        where: { id: traspasoId },
        data: { estatus: 'aprobado', aprobadoPorId: user.userId, actualizadoEn: new Date() },
      })

      // Create notifications for all active users at the origin branch
      const [producto, sucursalDestino, originUsers] = await Promise.all([
        prisma.producto.findUnique({ where: { id: traspaso.productoId }, select: { nombre: true } }),
        prisma.sucursal.findUnique({ where: { id: traspaso.sucursalDestinoId }, select: { nombre: true } }),
        prisma.usuario.findMany({
          where: { sucursalId: traspaso.sucursalOrigenId, activo: true },
          select: { id: true },
        }),
      ])

      if (originUsers.length > 0) {
        const mensaje = `Traspaso #${traspasoId} aprobado: preparar ${traspaso.cantidad}x "${producto?.nombre ?? 'Producto'}" para enviar a ${sucursalDestino?.nombre ?? 'otra sucursal'}.`
        await prisma.notificacion.createMany({
          data: originUsers.map(u => ({
            usuarioId: u.id,
            traspasoId,
            mensaje,
          })),
        })
      }
    } else {
      // Reject — just update status
      await prisma.traspaso.update({
        where: { id: traspasoId },
        data: { estatus: 'rechazado', aprobadoPorId: user.userId, actualizadoEn: new Date() },
      })
    }

    await audit({ accion: estatus === 'aprobado' ? 'TRASPASO_APPROVED' : 'TRASPASO_REJECTED', actorId: user.userId, actorEmail: user.email, entidad: 'traspaso', entidadId: traspasoId, ip: getClientIp(request) })

    return NextResponse.json({ ok: true })
  } catch (err) {
    logger.error('[PATCH /api/admin/traspasos/[id]]', err)
    return NextResponse.json({ error: 'Error al procesar traspaso' }, { status: 500 })
  }
}
