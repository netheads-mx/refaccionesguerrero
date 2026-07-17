import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(COOKIE_NAME)?.value
    const user = token ? await verifyToken(token) : null
    if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { searchParams } = request.nextUrl
    const sucursalId = searchParams.get('sucursalId')
      ? Number(searchParams.get('sucursalId'))
      : user.sucursalId

    if (!sucursalId) return NextResponse.json({ error: 'Sucursal requerida' }, { status: 400 })

    if (user.rol === 'cajero' && user.sucursalId !== sucursalId) {
      return NextResponse.json({ error: 'Sin acceso a esa sucursal' }, { status: 403 })
    }

    const sucursal = await prisma.sucursal.findUnique({ where: { id: sucursalId } })
    if (!sucursal) return NextResponse.json({ error: 'Sucursal no encontrada' }, { status: 404 })

    // Use Mexico City timezone so "today" matches the user's local date
    const now = new Date()
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Mexico_City',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    })
    const p: Record<string, number> = {}
    for (const part of dtf.formatToParts(now)) {
      if (part.type !== 'literal') p[part.type] = Number(part.value)
    }
    // Compute offset: UTC - MX (ms)
    const mxNowMs  = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second)
    const utcNowMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds())
    const offsetMs = utcNowMs - mxNowMs
    // Midnight and end-of-day in Mexico City, expressed as UTC
    const hoyInicioUTC = new Date(Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0) + offsetMs)
    const hoyFinUTC    = new Date(Date.UTC(p.year, p.month - 1, p.day, 23, 59, 59, 999) + offsetMs)

    console.log('[corte/preview] MX date:', `${p.year}-${p.month}-${p.day}`, 'offset:', offsetMs / 3600000, 'h', 'range:', hoyInicioUTC.toISOString(), '→', hoyFinUTC.toISOString())

    const ventas = await prisma.venta.findMany({
      where: { sucursalId, corteId: null, fecha: { gte: hoyInicioUTC, lte: hoyFinUTC } },
      orderBy: { fecha: 'asc' },
      select: {
        id: true, fecha: true, metodoPago: true, subtotal: true, ivaPorcentaje: true, descuentoPorcentaje: true, totalConIva: true,
        usuario: { select: { nombre: true, apellido: true } },
        detalles: {
          select: {
            cantidad: true, precioUnit: true, subtotal: true,
            producto: { select: { nombre: true } },
          },
        },
      },
    })

    const round2 = (n: number) => Math.round(n * 100) / 100

    const totals = ventas.reduce(
      (acc, v) => {
        const sub           = Number(v.subtotal)
        const total          = Number(v.totalConIva)
        const descuentoMonto = round2(sub * (Number(v.descuentoPorcentaje) / 100))
        return {
          count:          acc.count + 1,
          efectivo:       acc.efectivo       + (v.metodoPago === 'efectivo'      ? total : 0),
          transferencia:  acc.transferencia  + (v.metodoPago === 'transferencia' ? total : 0),
          subtotal:       acc.subtotal       + sub,
          totalDescuento: acc.totalDescuento + descuentoMonto,
          totalIva:       acc.totalIva       + round2(total - sub + descuentoMonto),
          totalConIva:    acc.totalConIva    + total,
        }
      },
      { count: 0, efectivo: 0, transferencia: 0, subtotal: 0, totalDescuento: 0, totalIva: 0, totalConIva: 0 }
    )

    const ventasList = ventas.map(v => {
      const sub           = Number(v.subtotal)
      const descuentoPct  = Number(v.descuentoPorcentaje)
      const descuentoMonto = round2(sub * (descuentoPct / 100))
      return {
        id:                  v.id,
        hora:                new Date(v.fecha).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
        metodoPago:          v.metodoPago,
        subtotal:            sub,
        descuentoPorcentaje: descuentoPct,
        descuentoMonto,
        totalIva:            round2(Number(v.totalConIva) - sub + descuentoMonto),
        totalConIva:         Number(v.totalConIva),
        usuario:             `${v.usuario.nombre} ${v.usuario.apellido}`,
        detalles:            v.detalles.map(d => ({
          producto:   d.producto.nombre,
          cantidad:   d.cantidad,
          precioUnit: Number(d.precioUnit),
          subtotal:   Number(d.subtotal),
        })),
      }
    })

    return NextResponse.json({ sucursalNombre: sucursal.nombre, ventas: ventasList, totals, hasSales: ventas.length > 0 })
  } catch (err) {
    console.error('[GET /api/corte/preview]', err)
    return NextResponse.json({ error: 'Error al obtener el corte' }, { status: 500 })
  }
}
