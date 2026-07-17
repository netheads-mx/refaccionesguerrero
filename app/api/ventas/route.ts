import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { PrismaClient } from '@/app/generated/prisma/client/client'
import { audit, getClientIp } from '@/lib/audit'
import { logger } from '@/lib/logger'

interface CartItem {
  productoId: number
  nombre: string
  precioUnitario: number
  cantidad: number
}

const VALID_METODO_PAGO = ['efectivo', 'transferencia'] as const

export async function POST(request: NextRequest) {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const user = await verifyToken(token)
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const { items, metodoPago, claveRastreo, descuentoPorcentaje: bodyDescuento, sucursalId: bodySucursalId } = (await request.json()) as {
    items: CartItem[]
    metodoPago: string
    claveRastreo?: string
    descuentoPorcentaje?: number
    sucursalId?: number
  }

  // Fetch max discount from config
  const maxDescuentoConfig = await prisma.configuracion.findUnique({ where: { clave: 'max_descuento_porcentaje' } })
  const maxDescuento = maxDescuentoConfig ? parseFloat(maxDescuentoConfig.valor) : 35

  // Validate discount: must be between 0 and configured max
  const descuentoPct = typeof bodyDescuento === 'number' && bodyDescuento >= 0 && bodyDescuento <= maxDescuento ? bodyDescuento : 0
  if (typeof bodyDescuento === 'number' && (bodyDescuento < 0 || bodyDescuento > maxDescuento)) {
    return NextResponse.json({ error: `El descuento debe estar entre 0% y ${maxDescuento}%` }, { status: 400 })
  }

  // Resolve which branch this sale belongs to
  // Administrators can override the branch via the body; others always use their assigned branch
  const ventaSucursalId = user.rol === 'administrador'
    ? (bodySucursalId ?? user.sucursalId ?? null)
    : (user.sucursalId ?? null)

  if (!items?.length || !metodoPago) {
    return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 })
  }

  // H3 - Validate metodoPago
  if (!VALID_METODO_PAGO.includes(metodoPago as typeof VALID_METODO_PAGO[number])) {
    return NextResponse.json({ error: 'Método de pago inválido. Debe ser "efectivo" o "transferencia"' }, { status: 400 })
  }

  // H5 - Validate items: positive integer cantidad and productoId
  for (const item of items) {
    if (!Number.isInteger(item.productoId) || item.productoId < 1) {
      return NextResponse.json({ error: 'productoId debe ser un entero positivo' }, { status: 400 })
    }
    if (!Number.isInteger(item.cantidad) || item.cantidad < 1) {
      return NextResponse.json({ error: 'cantidad debe ser un entero positivo (>= 1)' }, { status: 400 })
    }
  }

  if (!ventaSucursalId) {
    return NextResponse.json({ error: 'Debes seleccionar una sucursal para procesar la venta' }, { status: 400 })
  }

  try {
    const venta = await prisma.$transaction(async (tx: Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>) => {
      // C1 - Fetch actual product prices from the database
      const productIds = items.map((i) => i.productoId)
      const productos = await tx.producto.findMany({
        where: { id: { in: productIds } },
        select: { id: true, precioUnitario: true, nombre: true },
      })
      const productoMap = new Map(productos.map((p) => [p.id, p]))

      // Verify all products exist
      for (const item of items) {
        if (!productoMap.has(item.productoId)) {
          throw new Error(`Producto con ID ${item.productoId} no encontrado`)
        }
      }

      // Validate stock in the sale's branch
      for (const item of items) {
        const inv = await tx.inventarioSucursal.findUnique({
          where: {
            productoId_sucursalId: {
              productoId: item.productoId,
              sucursalId: ventaSucursalId,
            },
          },
        })
        const producto = productoMap.get(item.productoId)!
        if (!inv || inv.stock < item.cantidad) {
          throw new Error(`Stock insuficiente para "${producto.nombre}"`)
        }
      }

      // C1 - Calculate subtotal using DB prices, not client-supplied prices
      const subtotal = items.reduce((s, i) => {
        const dbPrice = Number(productoMap.get(i.productoId)!.precioUnitario)
        return s + dbPrice * i.cantidad
      }, 0)
      const descuentoMonto = subtotal * (descuentoPct / 100)
      const ivaPct     = 0
      const totalConIva = subtotal - descuentoMonto

      const venta = await tx.venta.create({
        data: {
          sucursalId:   ventaSucursalId,
          usuarioId:    user.userId,
          metodoPago:   metodoPago as 'efectivo' | 'transferencia',
          claveRastreo: metodoPago === 'transferencia' ? (claveRastreo?.trim() || null) : null,
          subtotal,
          descuentoPorcentaje: descuentoPct,
          ivaPorcentaje: ivaPct,
          totalConIva,
          detalles: {
            create: items.map((i) => {
              const dbPrice = Number(productoMap.get(i.productoId)!.precioUnitario)
              return {
                productoId: i.productoId,
                cantidad:   i.cantidad,
                precioUnit: dbPrice,
                subtotal:   dbPrice * i.cantidad,
              }
            }),
          },
        },
      })

      // Decrement stock in the branch inventory
      for (const item of items) {
        await tx.inventarioSucursal.update({
          where: {
            productoId_sucursalId: {
              productoId: item.productoId,
              sucursalId: ventaSucursalId,
            },
          },
          data: { stock: { decrement: item.cantidad } },
        })
      }

      return venta
    })

    await audit({ accion: 'SALE_CREATED', actorId: user.userId, actorEmail: user.email, entidad: 'venta', entidadId: venta.id, ip: getClientIp(request) })

    return NextResponse.json({ id: venta.id, totalConIva: venta.totalConIva })
  } catch (err) {
    // M3 - Don't leak raw error messages; only pass through known business errors
    const rawMessage = err instanceof Error ? err.message : ''
    const isBusinessError = rawMessage.startsWith('Stock insuficiente') || rawMessage.startsWith('Producto con ID')
    if (!isBusinessError) {
      logger.error('Error al procesar la venta:', err)
    }
    return NextResponse.json(
      { error: isBusinessError ? rawMessage : 'Error al procesar la venta' },
      { status: 422 }
    )
  }
}

export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  const user = token ? await verifyToken(token) : null
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  // M2 - Cross-branch data leak: cajeros only see their own branch
  const where = user.rol === 'cajero'
    ? { sucursalId: user.sucursalId ?? -1 }
    : {}

  const ventas = await prisma.venta.findMany({
    where,
    take: 20,
    orderBy: { fecha: 'desc' },
    include: {
      usuario:  { select: { nombre: true, apellido: true } },
      sucursal: { select: { nombre: true } },
      detalles: { include: { producto: { select: { nombre: true } } } },
    },
  })
  return NextResponse.json(ventas)
}
