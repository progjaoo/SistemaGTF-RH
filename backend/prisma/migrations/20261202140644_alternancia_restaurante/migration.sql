-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "alternationEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "alternationStartDate" DATE,
ADD COLUMN     "compensationTarget" DECIMAL(10,2),
ADD COLUMN     "restaurantName" TEXT NOT NULL DEFAULT 'Cafu Gourmet';

-- CreateTable
CREATE TABLE "RestaurantWeekOverride" (
    "weekStart" DATE NOT NULL,
    "paysRestaurant" BOOLEAN NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "createdById" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestaurantWeekOverride_pkey" PRIMARY KEY ("weekStart")
);
