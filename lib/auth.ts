import { SignJWT, jwtVerify } from 'jose'
import { randomBytes } from 'crypto'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/prisma'

// R-06: JWT secret validation
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is not set')
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn('[SECURITY] JWT_SECRET should be at least 32 characters for adequate security')
}

const secret = new TextEncoder().encode(process.env.JWT_SECRET)
const COOKIE_NAME = 'ag_token'

export { COOKIE_NAME }

export interface AuthPayload {
  userId: number
  email: string
  nombre: string
  apellido: string
  rol: 'administrador' | 'manager' | 'cajero'
  sucursalId: number | null
}

export async function signToken(payload: AuthPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30m')
    .sign(secret)
}

export async function verifyToken(token: string): Promise<AuthPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret)
    return payload as unknown as AuthPayload
  } catch {
    return null
  }
}

// R-09: Refresh token support
export function generateRefreshToken(): string {
  return randomBytes(40).toString('hex')
}

// R-01 + R-02: Centralized auth with DB re-validation
type Rol = 'administrador' | 'manager' | 'cajero'

export class AuthError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function requireAuth(allowedRoles?: Rol[]): Promise<AuthPayload> {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) throw new AuthError('No autenticado', 401)

  const payload = await verifyToken(token)
  if (!payload) throw new AuthError('Token inválido', 401)

  // Re-validate against DB
  const dbUser = await prisma.usuario.findUnique({
    where: { id: payload.userId },
    select: { id: true, activo: true, rol: true, sucursalId: true }
  })

  if (!dbUser || !dbUser.activo) throw new AuthError('Usuario inactivo', 401)

  // Use DB role (not JWT role) for authorization
  const currentRol = dbUser.rol as Rol
  if (allowedRoles && !allowedRoles.includes(currentRol)) {
    throw new AuthError('Sin permisos', 403)
  }

  // Return payload with current DB values
  return { ...payload, rol: currentRol, sucursalId: dbUser.sucursalId }
}
