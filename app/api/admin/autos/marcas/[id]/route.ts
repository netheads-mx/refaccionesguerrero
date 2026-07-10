import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, AuthError } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const { id } = await params
    const numId = Number(id)
    if (!numId || isNaN(numId)) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

    const { nombre, pais } = await request.json()
    if (!nombre?.trim()) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 })

    const marca = await prisma.marcaAuto.update({
      where: { id: numId },
      data: { nombre: nombre.trim(), pais: pais?.trim() || null },
    })
    return NextResponse.json(marca)
  } catch (err) {
    console.error('[PATCH /api/admin/autos/marcas/[id]]', err)
    return NextResponse.json({ error: 'Error al actualizar marca' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try { await requireAuth(['administrador', 'manager']) } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'No autorizado' }, { status: e instanceof AuthError ? e.status : 401 })
  }

  try {
    const { id } = await params
    const numId = Number(id)
    if (!numId || isNaN(numId)) return NextResponse.json({ error: 'ID inválido' }, { status: 400 })

    await prisma.$transaction(async (tx) => {
      const modelos = await tx.modeloAuto.findMany({ where: { marcaId: numId }, select: { id: true } })
      const modeloIds = modelos.map((m: { id: number }) => m.id)
      await tx.versionAuto.deleteMany({ where: { modeloId: { in: modeloIds } } })
      await tx.modeloAuto.deleteMany({ where: { marcaId: numId } })
      await tx.marcaAuto.delete({ where: { id: numId } })
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[DELETE /api/admin/autos/marcas/[id]]', err)
    return NextResponse.json({ error: 'Error al eliminar marca' }, { status: 500 })
  }
}
