-- Percobaan pembayaran baru memakai invoice unik; percobaan lama tidak diaktifkan kembali.
ALTER TABLE "jastip_payment_intents" ADD COLUMN "attempt" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "jastip_payment_intents" ADD COLUMN "checkout_url" TEXT;
ALTER TABLE "jastip_payment_intents" DROP CONSTRAINT "jastip_payment_intents_status";
ALTER TABLE "jastip_payment_intents" ADD CONSTRAINT "jastip_payment_intents_status"
  CHECK ("status" IN ('menyiapkan', 'menunggu', 'lunas', 'kedaluwarsa', 'batal'));
ALTER TABLE "jastip_payment_intents" ADD CONSTRAINT "jastip_payment_intents_attempt_positif" CHECK ("attempt" > 0);
DROP INDEX "jastip_payment_intents_order_id_jenis_offer_version_key";
CREATE UNIQUE INDEX "jastip_payment_intents_order_id_jenis_offer_version_attempt_key"
  ON "jastip_payment_intents"("order_id", "jenis", "offer_version", "attempt");

CREATE OR REPLACE FUNCTION "jastip_payment_intents_tolak_ubah"() RETURNS trigger AS $$
BEGIN
    IF NEW."invoice" IS DISTINCT FROM OLD."invoice"
       OR NEW."order_id" IS DISTINCT FROM OLD."order_id"
       OR NEW."jenis" IS DISTINCT FROM OLD."jenis"
       OR NEW."offer_version" IS DISTINCT FROM OLD."offer_version"
       OR NEW."attempt" IS DISTINCT FROM OLD."attempt"
       OR NEW."metode" IS DISTINCT FROM OLD."metode"
       OR NEW."neto_dana" IS DISTINCT FROM OLD."neto_dana"
       OR NEW."biaya_doku" IS DISTINCT FROM OLD."biaya_doku"
       OR NEW."bruto" IS DISTINCT FROM OLD."bruto"
       OR (OLD."checkout_url" IS NOT NULL AND NEW."checkout_url" IS DISTINCT FROM OLD."checkout_url")
    THEN
        RAISE EXCEPTION 'JastipPaymentIntent % tidak boleh mengubah identitas/tagihan/URL checkout', OLD."invoice";
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
