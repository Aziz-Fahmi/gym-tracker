-- CreateTable
CREATE TABLE "PowerSplitBlock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "blockNumber" INTEGER NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "ruleSetVersion" INTEGER NOT NULL DEFAULT 1,
    "plates" TEXT NOT NULL,
    "maxes" TEXT NOT NULL,
    "bumps" TEXT NOT NULL,
    "extensionWeeksTaken" INTEGER NOT NULL DEFAULT 0,
    "overrides" TEXT NOT NULL DEFAULT '[]',
    "lockedWeekNumbers" TEXT NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PowerSplitBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PowerSplitAudit" (
    "id" TEXT NOT NULL,
    "blockId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "undone" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PowerSplitAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PowerSplitBlockHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "blockId" TEXT NOT NULL,
    "blockNumber" INTEGER NOT NULL,
    "liftSummaries" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PowerSplitBlockHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PowerSplitBlock_userId_blockNumber_idx" ON "PowerSplitBlock"("userId", "blockNumber");

-- CreateIndex
CREATE INDEX "PowerSplitAudit_blockId_createdAt_idx" ON "PowerSplitAudit"("blockId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PowerSplitBlockHistory_blockId_key" ON "PowerSplitBlockHistory"("blockId");

-- CreateIndex
CREATE INDEX "PowerSplitBlockHistory_userId_blockNumber_idx" ON "PowerSplitBlockHistory"("userId", "blockNumber");

-- AddForeignKey
ALTER TABLE "PowerSplitBlock" ADD CONSTRAINT "PowerSplitBlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PowerSplitAudit" ADD CONSTRAINT "PowerSplitAudit_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "PowerSplitBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PowerSplitBlockHistory" ADD CONSTRAINT "PowerSplitBlockHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PowerSplitBlockHistory" ADD CONSTRAINT "PowerSplitBlockHistory_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "PowerSplitBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
