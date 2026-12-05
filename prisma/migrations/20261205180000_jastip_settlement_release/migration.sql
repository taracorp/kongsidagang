-- Satu release DOKU per payment intent. Request-Id wajib disimpan sebelum HTTP.
CREATE TABLE "jastip_settlement_releases" (
  "id" TEXT NOT NULL,
  "intent_id" TEXT NOT NULL,
  "invoice" TEXT NOT NULL,
  "bruto" INTEGER NOT NULL,
  "checkout_request_id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "bank_account_id" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'disiapkan',
  "settlement_date" TEXT,
  "settlement_amount" INTEGER,
  "response_at" TIMESTAMP(3),
  "error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "jastip_settlement_releases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "jastip_settlement_releases_intent_id_fkey" FOREIGN KEY ("intent_id") REFERENCES "jastip_payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "jastip_settlement_releases_bruto_positif" CHECK ("bruto" > 0),
  CONSTRAINT "jastip_settlement_releases_status" CHECK ("status" IN ('disiapkan','tidak_pasti','diterima','terverifikasi'))
);
CREATE UNIQUE INDEX "jastip_settlement_releases_intent_id_key" ON "jastip_settlement_releases"("intent_id");
CREATE UNIQUE INDEX "jastip_settlement_releases_request_id_key" ON "jastip_settlement_releases"("request_id");
CREATE INDEX "jastip_settlement_releases_status_created_at_idx" ON "jastip_settlement_releases"("status", "created_at");

CREATE OR REPLACE FUNCTION "jastip_settlement_release_tolak_ubah_identitas"() RETURNS trigger AS $$
BEGIN
  IF NEW."intent_id" IS DISTINCT FROM OLD."intent_id"
     OR NEW."invoice" IS DISTINCT FROM OLD."invoice"
     OR NEW."bruto" IS DISTINCT FROM OLD."bruto"
     OR NEW."checkout_request_id" IS DISTINCT FROM OLD."checkout_request_id"
     OR NEW."request_id" IS DISTINCT FROM OLD."request_id"
     OR NEW."bank_account_id" IS DISTINCT FROM OLD."bank_account_id" THEN
    RAISE EXCEPTION 'Identitas release DOKU tidak boleh diubah';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "jastip_settlement_release_identitas_beku"
  BEFORE UPDATE ON "jastip_settlement_releases"
  FOR EACH ROW EXECUTE FUNCTION "jastip_settlement_release_tolak_ubah_identitas"();
