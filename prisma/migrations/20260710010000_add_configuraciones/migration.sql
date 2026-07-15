-- CreateTable
CREATE TABLE "configuraciones" (
    "id" SERIAL NOT NULL,
    "clave" VARCHAR(100) NOT NULL,
    "valor" TEXT NOT NULL,
    "descripcion" VARCHAR(500),
    "actualizado_en" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT "configuraciones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "configuraciones_clave_key" ON "configuraciones"("clave");

-- Seed default max discount
INSERT INTO "configuraciones" ("clave", "valor", "descripcion")
VALUES ('max_descuento_porcentaje', '35', 'Porcentaje máximo de descuento permitido en ventas');
