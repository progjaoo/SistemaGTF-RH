-- CreateEnum
CREATE TYPE "ContractType" AS ENUM ('CLT', 'PJ');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'FINANCEIRO';

-- DropForeignKey
ALTER TABLE "MealRecord" DROP CONSTRAINT "MealRecord_registeredById_fkey";

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "contractType" "ContractType" NOT NULL DEFAULT 'CLT';

-- AlterTable
ALTER TABLE "MealRecord" ADD COLUMN     "managerEditReason" VARCHAR(300),
ADD COLUMN     "managerEditedAt" TIMESTAMP(3),
ADD COLUMN     "managerEditedById" UUID,
ADD COLUMN     "previousStatus" "ConfirmationStatus",
ADD COLUMN     "unitPrice" DECIMAL(10,2);

-- CreateTable
CREATE TABLE "AppSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "cltPrice" DECIMAL(10,2) NOT NULL DEFAULT 8.50,
    "pjPrice" DECIMAL(10,2) NOT NULL DEFAULT 12.50,
    "basketValue" DECIMAL(10,2),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MealDispute" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "response" VARCHAR(500),
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MealDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthClose" (
    "month" VARCHAR(7) NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" UUID,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "MonthClose_pkey" PRIMARY KEY ("month")
);

-- CreateIndex
CREATE INDEX "MealDispute_status_idx" ON "MealDispute"("status");

-- CreateIndex
CREATE INDEX "MealDispute_employeeId_date_idx" ON "MealDispute"("employeeId", "date");

-- AddForeignKey
ALTER TABLE "MealRecord" ADD CONSTRAINT "MealRecord_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealRecord" ADD CONSTRAINT "MealRecord_managerEditedById_fkey" FOREIGN KEY ("managerEditedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealDispute" ADD CONSTRAINT "MealDispute_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealDispute" ADD CONSTRAINT "MealDispute_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthClose" ADD CONSTRAINT "MonthClose_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
