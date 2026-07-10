import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, AuthError } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function GET(request: NextRequest) {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const modeloId = request.nextUrl.searchParams.get('modeloId')
    const versiones = await prisma.versionAuto.findMany({
      where: modeloId ? { modeloId: Number(modeloId) } : undefined,
      orderBy: [{ anioInicio: 'asc' }, { nombre: 'asc' }],
    })
    return NextResponse.json(versiones)
  } catch (err) {
    console.error('[GET /api/admin/autos/versiones]', err)
    return NextResponse.json({ error: 'Error al obtener versiones' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const { nombre, modeloId, anioInicio, anioFin, motor, transmision } = await request.json()
    if (!nombre?.trim()) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 })
    if (!modeloId) return NextResponse.json({ error: 'Modelo requerido' }, { status: 400 })
    if (!anioInicio) return NextResponse.json({ error: 'Año de inicio requerido' }, { status: 400 })

    const version = await prisma.versionAuto.create({
      data: {
        nombre: nombre.trim(),
        modeloId: Number(modeloId),
        anioInicio: Number(anioInicio),
        anioFin: anioFin ? Number(anioFin) : null,
        motor: motor?.trim() || null,
        transmision: transmision?.trim() || null,
      },
    })
    return NextResponse.json(version, { status: 201 })
  } catch (err) {
    console.error('[POST /api/admin/autos/versiones]', err)
    return NextResponse.json({ error: 'Error al crear versión' }, { status: 500 })
  }
}
