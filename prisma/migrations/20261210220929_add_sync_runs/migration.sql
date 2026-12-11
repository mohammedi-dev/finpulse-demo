-- CreateTable
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "trigger" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'SUCCESS',
    "ingStatus" TEXT,
    "ingAdded" INTEGER NOT NULL DEFAULT 0,
    "ingReconciled" INTEGER NOT NULL DEFAULT 0,
    "etfStatus" TEXT,
    "etfUpdated" INTEGER NOT NULL DEFAULT 0,
    "gmailStatus" TEXT,
    "gmailCreated" INTEGER NOT NULL DEFAULT 0,
    "alertSent" BOOLEAN NOT NULL DEFAULT false,
    "summary" TEXT,
    "errorDetail" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME
);

-- CreateIndex
CREATE INDEX "SyncRun_startedAt_idx" ON "SyncRun"("startedAt");
