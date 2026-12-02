-- Troca MonthClose (fechamento de 1 passo) por MonthCycle + MonthCycleVersion.
-- Os meses já fechados são COPIADOS como versão 1 antes de remover a tabela antiga.
-- CreateEnum
CREATE TYPE "CycleStatus" AS ENUM ('OPEN', 'REVIEW', 'CLOSED');

-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "closeDueDays" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "contractConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "registration" VARCHAR(30);

-- CreateTable
CREATE TABLE "MonthCycle" (
    "month" VARCHAR(7) NOT NULL,
    "status" "CycleStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "sentById" UUID,
    "sentByName" TEXT,
    "returnedAt" TIMESTAMP(3),
    "returnedByName" TEXT,
    "returnNote" VARCHAR(1000),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthCycle_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "MonthCycleVersion" (
    "id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshotHash" VARCHAR(64) NOT NULL,
    "sentById" UUID,
    "sentByName" TEXT,
    "sentAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "selfApproved" BOOLEAN NOT NULL DEFAULT false,
    "reopenedAt" TIMESTAMP(3),
    "reopenedByName" TEXT,
    "reopenReason" VARCHAR(500),

    CONSTRAINT "MonthCycleVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MonthCycle_status_idx" ON "MonthCycle"("status");

-- CreateIndex
CREATE UNIQUE INDEX "MonthCycleVersion_month_version_key" ON "MonthCycleVersion"("month", "version");

-- AddForeignKey
ALTER TABLE "MonthCycleVersion" ADD CONSTRAINT "MonthCycleVersion_month_fkey" FOREIGN KEY ("month") REFERENCES "MonthCycle"("month") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Copia os fechamentos existentes (fechados = CLOSED v1).
INSERT INTO "MonthCycle" ("month", "status", "version", "openedAt", "sentAt", "sentById", "sentByName", "updatedAt")
SELECT mc."month", 'CLOSED', 1, mc."closedAt", mc."closedAt", mc."closedById", u."name", NOW()
FROM "MonthClose" mc LEFT JOIN "User" u ON u."id" = mc."closedById";

INSERT INTO "MonthCycleVersion" ("id", "month", "version", "snapshot", "snapshotHash", "sentById", "sentByName", "sentAt",
  "approvedById", "approvedByName", "approvedAt", "selfApproved")
SELECT gen_random_uuid(), mc."month", 1, mc."snapshot", 'migrado-do-fechamento-antigo', mc."closedById", u."name", mc."closedAt",
  mc."closedById", u."name", mc."closedAt", true
FROM "MonthClose" mc LEFT JOIN "User" u ON u."id" = mc."closedById";

-- Remove a tabela antiga só depois da cópia.
ALTER TABLE "MonthClose" DROP CONSTRAINT "MonthClose_closedById_fkey";
DROP TABLE "MonthClose";
