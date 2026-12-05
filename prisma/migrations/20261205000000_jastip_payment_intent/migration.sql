-- Payment intent Jastiper — invoice beku per (pesanan, tahap, versi penawaran).
-- Hanya membuat SATU tabel baru + indeks + trigger; tidak menyentuh tabel Jastip lain.
-- Dana Jastip tetap terpisah dari wallets / balance / topup_orders.

CREATE TABLE "jastip_payment_intents" (
    "id" TEXT NOT NULL,
    "invoice" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "jenis" TEXT NOT NULL,
    "offer_version" INTEGER NOT NULL,
    "metode" TEXT NOT NULL,
    "neto_dana" INTEGER NOT NULL,
    "biaya_doku" INTEGER NOT NULL DEFAULT 0,
    "bruto" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'menunggu',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jastip_payment_intents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jastip_payment_intents_jenis" CHECK ("jenis" IN ('pokok', 'tambahan')),
    CONSTRAINT "jastip_payment_intents_metode" CHECK ("metode" = 'QRIS' OR "metode" LIKE 'VIRTUAL_ACCOUNT_%'),
    CONSTRAINT "jastip_payment_intents_offer_version" CHECK ("offer_version" > 0),
    CONSTRAINT "jastip_payment_intents_neto_positif" CHECK ("neto_dana" > 0),
    CONSTRAINT "jastip_payment_intents_biaya_nonnegatif" CHECK ("biaya_doku" >= 0),
    CONSTRAINT "jastip_payment_intents_bruto_positif" CHECK ("bruto" > 0),
    CONSTRAINT "jastip_payment_intents_bruto_sama" CHECK ("bruto" = "neto_dana" + "biaya_doku"),
    CONSTRAINT "jastip_payment_intents_status" CHECK ("status" IN ('menunggu', 'lunas', 'kedaluwarsa', 'batal'))
);

-- Satu invoice unik, dan satu intent per (pesanan, tahap, versi penawaran).
CREATE UNIQUE INDEX "jastip_payment_intents_invoice_key" ON "jastip_payment_intents"("invoice");
CREATE UNIQUE INDEX "jastip_payment_intents_order_id_jenis_offer_version_key" ON "jastip_payment_intents"("order_id", "jenis", "offer_version");
CREATE INDEX "jastip_payment_intents_order_id_status_idx" ON "jastip_payment_intents"("order_id", "status");

ALTER TABLE "jastip_payment_intents" ADD CONSTRAINT "jastip_payment_intents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Invoice yang sudah dibuat tidak boleh diganti metode/nominal/identitasnya.
-- Status, expires_at, dan updated_at tetap boleh berubah (mis. menunggu → lunas/kedaluwarsa).
CREATE OR REPLACE FUNCTION "jastip_payment_intents_tolak_ubah"() RETURNS trigger AS $$
BEGIN
    IF NEW."invoice" IS DISTINCT FROM OLD."invoice"
       OR NEW."order_id" IS DISTINCT FROM OLD."order_id"
       OR NEW."jenis" IS DISTINCT FROM OLD."jenis"
       OR NEW."offer_version" IS DISTINCT FROM OLD."offer_version"
       OR NEW."metode" IS DISTINCT FROM OLD."metode"
       OR NEW."neto_dana" IS DISTINCT FROM OLD."neto_dana"
       OR NEW."biaya_doku" IS DISTINCT FROM OLD."biaya_doku"
       OR NEW."bruto" IS DISTINCT FROM OLD."bruto"
    THEN
        RAISE EXCEPTION 'JastipPaymentIntent % tidak boleh mengubah metode/nominal/invoice', OLD."invoice";
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "jastip_payment_intents_tolak_ubah"
BEFORE UPDATE ON "jastip_payment_intents"
FOR EACH ROW EXECUTE FUNCTION "jastip_payment_intents_tolak_ubah"();
