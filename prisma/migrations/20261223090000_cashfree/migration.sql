-- Preserve the original gateway identity of all existing transactions.
UPDATE "payment_gateway_configs" SET "is_enabled" = false, "is_primary" = false, "traffic_weight" = 0 WHERE "gateway" <> 'CASHFREE';
-- AlterTable
ALTER TABLE "payments" ALTER COLUMN "gateway" SET DEFAULT 'CASHFREE';

-- AlterTable
ALTER TABLE "wallet_topups" ALTER COLUMN "gateway" SET DEFAULT 'CASHFREE';

-- CreateTable
CREATE TABLE "customer_topups" (
    "merchant_txn_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "gateway_payment_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "next_check_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_topups_pkey" PRIMARY KEY ("merchant_txn_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_topups_gateway_payment_id_key" ON "customer_topups"("gateway_payment_id");

-- CreateIndex
CREATE INDEX "customer_topups_completed_at_next_check_at_idx" ON "customer_topups"("completed_at", "next_check_at");

-- CreateIndex
CREATE INDEX "payments_gateway_status_next_check_at_idx" ON "payments"("gateway", "status", "next_check_at");

-- CreateIndex
CREATE INDEX "wallet_topups_gateway_order_id_idx" ON "wallet_topups"("gateway_order_id");

-- AddForeignKey
ALTER TABLE "customer_topups" ADD CONSTRAINT "customer_topups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

