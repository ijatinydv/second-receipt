export const migration = "CREATE UNIQUE INDEX IF NOT EXISTS idx_refunds_merchant_refund\nON refunds (merchant_id, refund_id);";
