import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, AuthError } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { audit, getClientIp } from '@/lib/audit'

interface UpdateRow {
  serie: string
  precio: number | string | null
  sucursales: Record<string, number | string | null>
}

export async function POST(req: NextRequest) {
  let user
  try {
    user = await requireAuth(['administrador', 'manager'])
  } catch (e) {
    const status = e instanceof AuthError ? e.status : 401
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status })
  }

  const { rows } = (await req.json()) as { rows: UpdateRow[] }
  if (!Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json({ error: 'No hay filas para procesar' }, { status: 400 })
  }
  if (rows.length > 500) {
    return NextResponse.json({ error: 'Máximo 500 filas por archivo' }, { status: 400 })
  }

  // Load sucursales for mapping name → id
  const sucursales = await prisma.sucursal.findMany({ select: { id: true, nombre: true } })
  const sucursalMap = new Map(sucursales.map(s => [s.nombre.toLowerCase(), s.id]))

  const results: { row: number; serie: string; status: 'ok' | 'error'; error?: string; updated: string[] }[] = []
  let updatedCount = 0
  let errorCount = 0

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const rowNum = i + 2 // +2 because row 1 is header, data starts at 2
    const serie = r.serie?.trim()
    const updatedFields: string[] = []

    if (!serie) {
      results.push({ row: rowNum, serie: '', status: 'error', error: 'Número de serie vacío', updated: [] })
      errorCount++
      continue
    }

    // Find product by serial number
    const producto = await prisma.producto.findUnique({
      where: { numeroSerie: serie },
      select: { id: true, numeroSerie: true },
    })

    if (!producto) {
      results.push({ row: rowNum, serie, status: 'error', error: `Producto con serie "${serie}" no existe`, updated: [] })
      errorCount++
      continue
    }

    try {
      // Update price if provided and valid
      const precio = r.precio
      if (precio !== null && precio !== '' && Number(precio) !== 0) {
        const precioNum = Number(precio)
        if (isNaN(precioNum) || precioNum < 0) {
          results.push({ row: rowNum, serie, status: 'error', error: `Precio inválido: "${precio}"`, updated: [] })
          errorCount++
          continue
        }
        await prisma.producto.update({
          where: { id: producto.id },
          data: { precioUnitario: precioNum },
        })
        updatedFields.push(`precio → ${precioNum}`)
      }

      // Update stock per sucursal
      for (const [sucursalName, stockValue] of Object.entries(r.sucursales)) {
        // Skip empty/null/0 values
        if (stockValue === null || stockValue === '' || Number(stockValue) === 0) continue

        const stockNum = Number(stockValue)
        if (isNaN(stockNum) || stockNum < 0 || !Number.isInteger(stockNum)) {
          results.push({ row: rowNum, serie, status: 'error', error: `Stock inválido para sucursal "${sucursalName}": "${stockValue}"`, updated: updatedFields })
          errorCount++
          continue
        }

        const sucursalId = sucursalMap.get(sucursalName.toLowerCase())
        if (!sucursalId) {
          results.push({ row: rowNum, serie, status: 'error', error: `Sucursal "${sucursalName}" no existe`, updated: updatedFields })
          errorCount++
          continue
        }

        await prisma.inventarioSucursal.upsert({
          where: { productoId_sucursalId: { productoId: producto.id, sucursalId } },
          update: { stock: stockNum },
          create: { productoId: producto.id, sucursalId, stock: stockNum },
        })
        updatedFields.push(`${sucursalName} → ${stockNum}`)
      }

      if (updatedFields.length > 0) {
        results.push({ row: rowNum, serie, status: 'ok', updated: updatedFields })
        updatedCount++
      } else {
        results.push({ row: rowNum, serie, status: 'ok', updated: [], error: 'Sin cambios (todos los valores vacíos o 0)' })
      }
    } catch (err) {
      results.push({ row: rowNum, serie, status: 'error', error: err instanceof Error ? err.message : 'Error desconocido', updated: [] })
      errorCount++
    }
  }

  // Audit log
  await audit({
    accion: 'INVENTORY_BULK_UPDATE',
    actorId: user.userId,
    actorEmail: user.email,
    entidad: 'producto',
    ip: getClientIp(req),
    detalles: `Bulk inventory update: ${updatedCount} updated, ${errorCount} errors, ${rows.length} total rows`,
  })

  return NextResponse.json({
    results,
    summary: { total: rows.length, updated: updatedCount, errors: errorCount },
  })
}
