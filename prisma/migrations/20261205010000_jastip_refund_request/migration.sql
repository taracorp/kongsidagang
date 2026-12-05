CREATE TABLE "jastip_refund_requests" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "diminta_oleh" TEXT NOT NULL,
    "alasan" TEXT NOT NULL,
    "nominal_dana" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'menunggu_provider',
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jastip_refund_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jastip_refund_requests_nominal_dana_check" CHECK ("nominal_dana" > 0)
);

CREATE UNIQUE INDEX "jastip_refund_requests_order_id_key" ON "jastip_refund_requests"("order_id");
CREATE UNIQUE INDEX "jastip_refund_requests_idempotency_key_key" ON "jastip_refund_requests"("idempotency_key");
CREATE INDEX "jastip_refund_requests_status_created_at_idx" ON "jastip_refund_requests"("status", "created_at");
ALTER TABLE "jastip_refund_requests" ADD CONSTRAINT "jastip_refund_requests_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
