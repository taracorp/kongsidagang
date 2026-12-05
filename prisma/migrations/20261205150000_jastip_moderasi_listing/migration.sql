-- Jejak keputusan moderator untuk semua listing Jastip yang akan terlihat publik.
ALTER TABLE "jastip_offers" ADD COLUMN "moderasi_oleh" TEXT;
ALTER TABLE "jastip_offers" ADD COLUMN "moderasi_alasan" TEXT;
ALTER TABLE "jastip_offers" ADD COLUMN "moderasi_at" TIMESTAMP(3);
CREATE INDEX "jastip_offers_status_created_at_idx" ON "jastip_offers"("status", "created_at" DESC);
