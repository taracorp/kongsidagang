-- Release settlement DOKU memerlukan Request-Id yang dipakai saat Checkout dibuat.
ALTER TABLE "jastip_payment_intents" ADD COLUMN "provider_request_id" TEXT;
CREATE UNIQUE INDEX "jastip_payment_intents_provider_request_id_key"
  ON "jastip_payment_intents"("provider_request_id");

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
       OR (OLD."provider_request_id" IS NOT NULL AND NEW."provider_request_id" IS DISTINCT FROM OLD."provider_request_id")
    THEN
        RAISE EXCEPTION 'JastipPaymentIntent % tidak boleh mengubah identitas/tagihan/URL/request provider', OLD."invoice";
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
