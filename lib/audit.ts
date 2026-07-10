import { prisma } from '@/lib/prisma'

type AuditAction =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'USER_CREATED'
  | 'USER_UPDATED'
  | 'USER_DEACTIVATED'
  | 'ROLE_CHANGED'
  | 'SALE_CREATED'
  | 'CORTE_CREATED'
  | 'TRASPASO_REQUESTED'
  | 'TRASPASO_APPROVED'
  | 'TRASPASO_REJECTED'
  | 'TRASPASO_COMPLETED'
  | 'PRODUCT_CREATED'
  | 'PRODUCT_UPDATED'
  | 'PRODUCT_BULK_UPLOAD'
  | 'COTIZACION_CREATED'
  | 'COTIZACION_CONVERTED'
  | 'MFA_ENABLED'
  | 'MFA_DISABLED'
  | 'INVENTORY_BULK_UPDATE'

interface AuditEntry {
  accion: AuditAction
  actorId?: number | null
  actorEmail?: string | null
  entidad?: string
  entidadId?: string | number
  ip?: string | null
  detalles?: string
}

export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        accion: entry.accion,
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        entidad: entry.entidad ?? null,
        entidadId: entry.entidadId != null ? String(entry.entidadId) : null,
        ip: entry.ip ?? null,
        detalles: entry.detalles ?? null,
      },
    })
  } catch {
    // Audit logging should never break the main flow
    console.error('[AUDIT] Failed to write audit log')
  }
}

export function getClientIp(request: Request): string | null {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    null
  )
}
