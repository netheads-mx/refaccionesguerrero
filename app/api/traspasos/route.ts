import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'
import { logger } from '@/lib/logger'

// POST — cashier or admin requests a product transfer to their branch
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const body = await request.json()
    const { productoId, sucursalOrigenId, cantidad = 1, nota } = body

    const sucursalDestinoId = user.sucursalId
    if (!sucursalDestinoId) {
      return NextResponse.json({ error: 'No tienes una sucursal asignada' }, { status: 400 })
    }

    if (!productoId || !sucursalOrigenId) {
      return NextResponse.json({ error: 'Producto y sucursal de origen requeridos' }, { status: 400 })
    }

    if (sucursalOrigenId === sucursalDestinoId) {
      return NextResponse.json({ error: 'No puedes traspasar a la misma sucursal' }, { status: 400 })
    }

    if (cantidad < 1) {
      return NextResponse.json({ error: 'La cantidad debe ser al menos 1' }, { status: 400 })
    }

    // Verify product exists and has stock at origin
    const inv = await prisma.inventarioSucursal.findUnique({
      where: { productoId_sucursalId: { productoId: Number(productoId), sucursalId: Number(sucursalOrigenId) } },
    })
    if (!inv || inv.stock < cantidad) {
      return NextResponse.json({ error: 'Stock insuficiente en la sucursal de origen' }, { status: 422 })
    }

    // Check for duplicate pending request
    const existing = await prisma.traspaso.findFirst({
      where: {
        productoId: Number(productoId),
        sucursalOrigenId: Number(sucursalOrigenId),
        sucursalDestinoId,
        estatus: 'pendiente',
      },
    })
    if (existing) {
      return NextResponse.json({ error: 'Ya existe una solicitud pendiente para este producto' }, { status: 409 })
    }

    const traspaso = await prisma.traspaso.create({
      data: {
        productoId: Number(productoId),
        sucursalOrigenId: Number(sucursalOrigenId),
        sucursalDestinoId,
        cantidad,
        solicitadoPorId: user.userId,
        nota: nota?.trim() || null,
      },
    })

    await audit({ accion: 'TRASPASO_REQUESTED', actorId: user.userId, actorEmail: user.email, entidad: 'traspaso', entidadId: traspaso.id, ip: getClientIp(request) })

    return NextResponse.json({ id: traspaso.id }, { status: 201 })
  } catch (err) {
    logger.error('[POST /api/traspasos]', err)
    return NextResponse.json({ error: 'Error al crear traspaso' }, { status: 500 })
  }
}
