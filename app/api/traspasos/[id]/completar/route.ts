import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'
import { logger } from '@/lib/logger'

// POST — origin-branch cashier confirms the transfer is ready, inventory moves now
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { id } = await params
    const traspasoId = Number(id)

    const traspaso = await prisma.traspaso.findUnique({
      where: { id: traspasoId },
      include: {
        producto: { select: { nombre: true } },
        sucursalOrigen: { select: { nombre: true } },
        sucursalDestino: { select: { nombre: true } },
      },
    })
    if (!traspaso) return NextResponse.json({ error: 'Traspaso no encontrado' }, { status: 404 })

    if (traspaso.estatus !== 'aprobado') {
      return NextResponse.json({ error: 'Solo se pueden completar traspasos aprobados' }, { status: 409 })
    }

    // Only users at the origin branch (or admins) can confirm
    if (user.rol !== 'administrador' && user.sucursalId !== traspaso.sucursalOrigenId) {
      return NextResponse.json({ error: 'Solo el personal de la sucursal de origen puede confirmar' }, { status: 403 })
    }

    // Move inventory in a transaction
    await prisma.$transaction(async (tx) => {
      // Verify stock still available at origin
      const inv = await tx.inventarioSucursal.findUnique({
        where: {
          productoId_sucursalId: {
            productoId: traspaso.productoId,
            sucursalId: traspaso.sucursalOrigenId,
          },
        },
      })
      if (!inv || inv.stock < traspaso.cantidad) {
        throw new Error('Stock insuficiente en sucursal de origen')
      }

      // Decrement source
      await tx.inventarioSucursal.update({
        where: {
          productoId_sucursalId: {
            productoId: traspaso.productoId,
            sucursalId: traspaso.sucursalOrigenId,
          },
        },
        data: { stock: { decrement: traspaso.cantidad } },
      })

      // Increment destination (upsert in case no inventory row exists yet)
      await tx.inventarioSucursal.upsert({
        where: {
          productoId_sucursalId: {
            productoId: traspaso.productoId,
            sucursalId: traspaso.sucursalDestinoId,
          },
        },
        update: { stock: { increment: traspaso.cantidad } },
        create: {
          productoId: traspaso.productoId,
          sucursalId: traspaso.sucursalDestinoId,
          stock: traspaso.cantidad,
        },
      })

      // Mark traspaso as completed
      await tx.traspaso.update({
        where: { id: traspasoId },
        data: { estatus: 'completado', actualizadoEn: new Date() },
      })
    })

    // Post-transaction: handle notifications (not critical for data integrity)
    await prisma.notificacion.updateMany({
      where: { traspasoId, leida: false },
      data: { leida: true },
    })

    await prisma.notificacion.create({
      data: {
        usuarioId: traspaso.solicitadoPorId,
        traspasoId,
        mensaje: `Traspaso #${traspasoId} completado: ${traspaso.cantidad}x "${traspaso.producto.nombre}" enviado desde ${traspaso.sucursalOrigen.nombre}.`,
      },
    })

    await audit({ accion: 'TRASPASO_COMPLETED', actorId: user.userId, actorEmail: user.email, entidad: 'traspaso', entidadId: traspasoId, ip: getClientIp(request) })

    return NextResponse.json({ ok: true })
  } catch (err) {
    logger.error('[POST /api/traspasos/[id]/completar]', err)
    return NextResponse.json({ error: 'Error al completar traspaso' }, { status: 500 })
  }
}
