-- AlterTable
ALTER TABLE "Milestone" ADD COLUMN     "acceptedQty" DECIMAL(18,4),
ADD COLUMN     "actualFinish" DATE,
ADD COLUMN     "actualQty" DECIMAL(18,4),
ADD COLUMN     "actualStart" DATE,
ADD COLUMN     "details" JSONB,
ADD COLUMN     "packageId" TEXT,
ADD COLUMN     "planTaskId" TEXT,
ADD COLUMN     "plannedStart" DATE,
ADD COLUMN     "targetQty" DECIMAL(18,4);

ALTER TABLE "Milestone" ADD COLUMN "requestId" TEXT, ADD COLUMN "payloadHash" TEXT;
CREATE UNIQUE INDEX "Milestone_requestId_key" ON "Milestone"("requestId");
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_request_hash_check"
 CHECK (("requestId" IS NULL AND "payloadHash" IS NULL) OR
 ("requestId" IS NOT NULL AND "payloadHash" IS NOT NULL AND length(trim("payloadHash")) > 0));

-- CreateTable
CREATE TABLE "ProjectSite" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "responsible" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectPackage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "siteId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "serialNumbers" TEXT NOT NULL DEFAULT '',
    "responsible" TEXT NOT NULL DEFAULT '',
    "template" TEXT NOT NULL DEFAULT 'INSTALLATION',
    "requiredPhases" TEXT[],
    "plannedStart" DATE,
    "plannedFinish" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectPackage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectSite_id_projectId_key" ON "ProjectSite"("id", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectSite_projectId_code_key" ON "ProjectSite"("projectId", "code");

-- CreateIndex
CREATE INDEX "ProjectPackage_siteId_projectId_idx" ON "ProjectPackage"("siteId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectPackage_id_projectId_key" ON "ProjectPackage"("id", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectPackage_projectId_code_key" ON "ProjectPackage"("projectId", "code");

-- CreateIndex
CREATE INDEX "Milestone_packageId_projectId_idx" ON "Milestone"("packageId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Milestone_planTaskId_projectId_key" ON "Milestone"("planTaskId", "projectId");

-- AddForeignKey
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_packageId_projectId_fkey" FOREIGN KEY ("packageId", "projectId") REFERENCES "ProjectPackage"("id", "projectId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_planTaskId_projectId_fkey" FOREIGN KEY ("planTaskId", "projectId") REFERENCES "PlanTask"("id", "projectId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSite" ADD CONSTRAINT "ProjectSite_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectPackage" ADD CONSTRAINT "ProjectPackage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectPackage" ADD CONSTRAINT "ProjectPackage_siteId_projectId_fkey" FOREIGN KEY ("siteId", "projectId") REFERENCES "ProjectSite"("id", "projectId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProjectSite" ADD CONSTRAINT "ProjectSite_identity_check"
 CHECK (length(trim(code)) > 0 AND length(trim(name)) > 0);
ALTER TABLE "ProjectPackage" ALTER COLUMN "requiredPhases" SET NOT NULL;
ALTER TABLE "ProjectPackage" ADD CONSTRAINT "ProjectPackage_fields_check"
 CHECK (quantity > 0 AND length(trim(code)) > 0 AND length(trim(name)) > 0
 AND length(trim(unit)) > 0 AND template IN ('SUPPLY','FABRICATION','INSTALLATION')
 AND cardinality("requiredPhases") BETWEEN 1 AND 5
 AND "requiredPhases" <@ ARRAY['PRODUCTION','FAT','DELIVERY','INSTALLATION','BAST']::text[]
 AND ("plannedStart" IS NULL OR "plannedFinish" IS NULL OR "plannedStart" <= "plannedFinish"));
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_package_quantity_check"
 CHECK (("packageId" IS NULL AND "planTaskId" IS NULL AND "targetQty" IS NULL AND "actualQty" IS NULL AND "acceptedQty" IS NULL)
 OR ("packageId" IS NOT NULL AND phase IS NOT NULL AND phase IN ('PRODUCTION','FAT','DELIVERY','INSTALLATION','BAST')
 AND "targetQty" IS NOT NULL AND "actualQty" IS NOT NULL AND "acceptedQty" IS NOT NULL
 AND "targetQty" > 0 AND "actualQty" >= 0 AND "actualQty" <= "targetQty"
 AND "acceptedQty" >= 0 AND "acceptedQty" <= "actualQty"
 AND (phase = 'DELIVERY' OR "acceptedQty" = 0)));
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_package_progress_check"
 CHECK ("packageId" IS NULL OR CASE WHEN "targetQty" > 0 THEN
 "progressPct" = CASE WHEN (CASE WHEN phase='DELIVERY' THEN "acceptedQty" ELSE "actualQty" END) = "targetQty"
 THEN 100 ELSE LEAST(99.99,round((CASE WHEN phase='DELIVERY' THEN "acceptedQty" ELSE "actualQty" END) * 100 / "targetQty",2)) END
 AND ((status='COMPLETED') = ((CASE WHEN phase='DELIVERY' THEN "acceptedQty" ELSE "actualQty" END) = "targetQty"))
 ELSE FALSE END);
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_package_dates_check"
 CHECK ("packageId" IS NULL OR (
 ("plannedStart" IS NULL OR "plannedStart" <= "plannedDate")
 AND (("actualQty"=0 AND "acceptedQty"=0) OR "actualStart" IS NOT NULL)
 AND ((status='COMPLETED') = ("actualFinish" IS NOT NULL))
 AND ("actualFinish" IS NULL OR ("actualStart" IS NOT NULL AND "actualStart" <= "actualFinish"))
 AND details IS NOT NULL AND jsonb_typeof(details)='object'));

-- Business data remains server-only under the existing application session model.
ALTER TABLE "ProjectSite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProjectPackage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ProjectSite", "ProjectPackage" FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
  REVOKE ALL ON "ProjectSite", "ProjectPackage" FROM anon;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
  REVOKE ALL ON "ProjectSite", "ProjectPackage" FROM authenticated;
 END IF;
END $$;
