-- AlterTable: Add MFA fields to usuarios
ALTER TABLE "usuarios" ADD COLUMN "mfa_secret" VARCHAR(255),
ADD COLUMN "mfa_enabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: Add expiry and converted fields to cotizaciones
ALTER TABLE "cotizaciones" ADD COLUMN "expira_en" TIMESTAMP(3),
ADD COLUMN "convertida" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable: audit_logs
CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "accion" VARCHAR(50) NOT NULL,
    "actor_id" INTEGER,
    "actor_email" VARCHAR(255),
    "entidad" VARCHAR(50),
    "entidad_id" VARCHAR(50),
    "ip" VARCHAR(45),
    "detalles" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable: refresh_tokens
CREATE TABLE "refresh_tokens" (
    "id" SERIAL NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "expira_en" TIMESTAMP(3) NOT NULL,
    "revocado" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_key" ON "refresh_tokens"("token");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
