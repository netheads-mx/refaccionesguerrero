import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, AuthError } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET() {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const sucursales = await prisma.sucursal.findMany({ orderBy: { nombre: 'asc' } })
    return NextResponse.json(sucursales)
  } catch (err) {
    console.error('[GET /api/admin/sucursales]', err)
    return NextResponse.json({ error: 'Error al obtener sucursales' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try { await requireAuth(['administrador']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const body = await request.json()
    const { nombre, direccion } = body

    if (!nombre?.trim())    return NextResponse.json({ error: 'Nombre requerido' },    { status: 400 })
    if (!direccion?.trim()) return NextResponse.json({ error: 'Dirección requerida' }, { status: 400 })

    const existing = await prisma.sucursal.findFirst({ where: { nombre: { equals: nombre.trim(), mode: 'insensitive' } } })
    if (existing) return NextResponse.json({ error: 'Ya existe una sucursal con ese nombre' }, { status: 409 })

    const sucursal = await prisma.sucursal.create({
      data: { nombre: nombre.trim(), direccion: direccion.trim() },
    })
    return NextResponse.json(sucursal, { status: 201 })
  } catch (err) {
    console.error('[POST /api/admin/sucursales]', err)
    return NextResponse.json({ error: 'Error al crear sucursal' }, { status: 500 })
  }
}
