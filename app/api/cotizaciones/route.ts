import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'
import { logger } from '@/lib/logger'

interface QuoteItem {
  productoId: number
  cantidad: number
  precioUnit: number
  subtotal: number
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const user = await verifyToken(token)
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const { items, sucursalId: bodySucursalId, nombreCliente } = (await request.json()) as {
    items: QuoteItem[]
    sucursalId?: number
    nombreCliente?: string
  }

  const cotizacionSucursalId = user.rol === 'administrador'
    ? (bodySucursalId ?? user.sucursalId ?? null)
    : (user.sucursalId ?? null)

  if (!items?.length) {
    return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 })
  }
  if (!cotizacionSucursalId) {
    return NextResponse.json({ error: 'Debes seleccionar una sucursal' }, { status: 400 })
  }

  try {
    // C1 - Fetch actual product prices from the database
    const productIds = items.map((i) => i.productoId)
    const productos = await prisma.producto.findMany({
      where: { id: { in: productIds } },
      select: { id: true, precioUnitario: true },
    })
    const productoMap = new Map(productos.map((p) => [p.id, p]))

    // Verify all products exist
    for (const item of items) {
      if (!productoMap.has(item.productoId)) {
        return NextResponse.json({ error: `Producto con ID ${item.productoId} no encontrado` }, { status: 400 })
      }
    }

    // Calculate total using DB prices
    const total = items.reduce((s, i) => {
      const dbPrice = Number(productoMap.get(i.productoId)!.precioUnitario)
      return s + dbPrice * i.cantidad
    }, 0)

    const cotizacion = await prisma.cotizacion.create({
      data: {
        sucursalId: cotizacionSucursalId,
        usuarioId: user.userId,
        nombreCliente: nombreCliente?.trim() || null,
        total,
        expiraEn: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        detalles: {
          create: items.map((i) => {
            const dbPrice = Number(productoMap.get(i.productoId)!.precioUnitario)
            return {
              productoId: i.productoId,
              cantidad: i.cantidad,
              precioUnit: dbPrice,
              subtotal: dbPrice * i.cantidad,
            }
          }),
        },
      },
    })

    await audit({ accion: 'COTIZACION_CREATED', actorId: user.userId, actorEmail: user.email, entidad: 'cotizacion', entidadId: cotizacion.id, ip: getClientIp(request) })

    return NextResponse.json({ id: cotizacion.id, total: cotizacion.total })
  } catch (err) {
    logger.error('Error al crear la cotización:', err)
    return NextResponse.json({ error: 'Error al crear la cotización' }, { status: 422 })
  }
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  const user = token ? await verifyToken(token) : null
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  // Admins see all quotes; managers and cajeros only see their branch
  const where = user.rol === 'administrador'
    ? {}
    : { sucursalId: user.sucursalId ?? -1 }

  // M5 - Pagination
  const { searchParams } = new URL(request.url)
  const skip = Math.max(0, Number(searchParams.get('skip')) || 0)
  const take = Math.min(200, Math.max(1, Number(searchParams.get('take')) || 50))

  const cotizaciones = await prisma.cotizacion.findMany({
    where,
    skip,
    take,
    orderBy: { fecha: 'desc' },
    include: {
      usuario: { select: { nombre: true, apellido: true } },
      sucursal: { select: { nombre: true } },
      detalles: { include: { producto: { select: { nombre: true, numeroSerie: true } } } },
    },
  })
  return NextResponse.json(cotizaciones)
}
