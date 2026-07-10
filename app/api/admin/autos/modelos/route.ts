import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, AuthError } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(request: NextRequest) {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const marcaId = request.nextUrl.searchParams.get('marcaId')
    const modelos = await prisma.modeloAuto.findMany({
      where: marcaId ? { marcaId: Number(marcaId) } : undefined,
      orderBy: { nombre: 'asc' },
      include: { _count: { select: { versiones: true } } },
    })
    return NextResponse.json(modelos)
  } catch (err) {
    console.error('[GET /api/admin/autos/modelos]', err)
    return NextResponse.json({ error: 'Error al obtener modelos' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const { nombre, marcaId } = await request.json()
    if (!nombre?.trim()) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 })
    if (!marcaId) return NextResponse.json({ error: 'Marca requerida' }, { status: 400 })

    const modelo = await prisma.modeloAuto.create({
      data: { nombre: nombre.trim(), marcaId: Number(marcaId) },
      include: { _count: { select: { versiones: true } } },
    })
    return NextResponse.json(modelo, { status: 201 })
  } catch (err) {
    console.error('[POST /api/admin/autos/modelos]', err)
    return NextResponse.json({ error: 'Error al crear modelo' }, { status: 500 })
  }
}
