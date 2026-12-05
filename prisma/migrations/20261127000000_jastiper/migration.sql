-- Jastiper MVP — PROTOTIPE/SANDBOX (belum dijalankan; menunggu persetujuan Tara).
-- Dana Jastip TERPISAH: tidak ada kolom, constraint, atau trigger yang menyentuh wallets / balance / topup_orders.
-- Angka limit/biaya/tenggat masih <TBD> di lib/domain/jastiper/aturan.ts.

-- CreateTable
CREATE TABLE "jastiper_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'calon',
    "rating_rata" INTEGER NOT NULL DEFAULT 0,
    "pesanan_selesai" INTEGER NOT NULL DEFAULT 0,
    "pembatalan" INTEGER NOT NULL DEFAULT 0,
    "bukti_terlambat" INTEGER NOT NULL DEFAULT 0,
    "sanksi_until" TIMESTAMP(3),
    "disetujui_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jastiper_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "jastip_offers" (
    "id" TEXT NOT NULL,
    "jenis" TEXT NOT NULL,
    "jastiper_id" TEXT,
    "pemesan_id" TEXT,
    "guest_key" TEXT,
    "order_id" TEXT,
    "offer_root_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "judul" TEXT NOT NULL,
    "kategori" TEXT,
    "lokasi" TEXT,
    "deskripsi" TEXT,
    "foto_url" TEXT NOT NULL,
    "foto_kota" TEXT,
    "foto_provinsi" TEXT,
    "harga_barang" INTEGER NOT NULL,
    "jasa_jastiper" INTEGER NOT NULL DEFAULT 0,
    "biaya_layanan" INTEGER NOT NULL DEFAULT 0,
    "ongkir" INTEGER NOT NULL DEFAULT 0,
    "biaya_pembayaran" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "kuota" INTEGER NOT NULL,
    "kuota_terpakai" INTEGER NOT NULL DEFAULT 0,
    "tenggat_slot" TIMESTAMP(3) NOT NULL,
    "tenggat_event" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draf',
    "alasan_perubahan" TEXT,
    "catatan_sandbox" TEXT,
    "dibuat_oleh" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_offers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jastip_offers_kuota_positif" CHECK ("kuota" > 0),
    CONSTRAINT "jastip_offers_total_positif" CHECK ("total" > 0),
    CONSTRAINT "jastip_offers_kuota_terpakai" CHECK ("kuota_terpakai" >= 0 AND "kuota_terpakai" <= "kuota")
);

CREATE TABLE "jastip_orders" (
    "id" TEXT NOT NULL,
    "invoice" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "offer_version" INTEGER NOT NULL,
    "pemesan_id" TEXT NOT NULL,
    "jastiper_id" TEXT NOT NULL,
    "jenis" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'menunggu_pembayaran',
    "total_dana" INTEGER NOT NULL,
    "dana_ditahan" INTEGER NOT NULL DEFAULT 0,
    "dibayar" INTEGER NOT NULL DEFAULT 0,
    "tambahan_dibayar" INTEGER NOT NULL DEFAULT 0,
    "setuju_harga_at" TIMESTAMP(3),
    "alasan_harga" TEXT,
    "payout_status" TEXT NOT NULL DEFAULT 'belum',
    "menunggu_pembelian_at" TIMESTAMP(3),
    "bukti_due_at" TIMESTAMP(3),
    "bukti_at" TIMESTAMP(3),
    "selesai_at" TIMESTAMP(3),
    "batal_alasan" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jastip_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jastip_orders_dana_positif" CHECK ("total_dana" > 0)
);

CREATE TABLE "jastip_fund_transactions" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "note" TEXT,
    "sumber" TEXT NOT NULL DEFAULT 'sandbox',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_fund_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jastip_fund_transactions_amount_positif" CHECK ("amount" > 0)
);

CREATE TABLE "jastip_payment_events" (
    "id" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "invoice" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "tujuan" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'diproses',
    "payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_payment_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "jastip_proofs" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "offer_version" INTEGER NOT NULL,
    "jastiper_id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "hash_file" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL,
    "kota" TEXT,
    "provinsi" TEXT,
    "exif_dibuang" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'aktif',
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_proofs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jastip_proofs_exif_dibuang" CHECK ("exif_dibuang" = true)
);

CREATE TABLE "jastip_proof_access" (
    "id" TEXT NOT NULL,
    "proof_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_proof_access_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "jastip_handovers" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "kode" TEXT,
    "resi" TEXT,
    "resi_foto_key" TEXT,
    "jastiper_konfirmasi_at" TIMESTAMP(3),
    "pemesan_konfirmasi_at" TIMESTAMP(3),
    "auto_confirm_at" TIMESTAMP(3),
    "selesai_at" TIMESTAMP(3),
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_handovers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "jastip_disputes" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "pembuka_id" TEXT NOT NULL,
    "alasan" TEXT NOT NULL,
    "foto_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'terbuka',
    "pihak_bersalah" TEXT,
    "putus_oleh" TEXT,
    "putus_alasan" TEXT,
    "putus_at" TIMESTAMP(3),
    "eskalasi_at" TIMESTAMP(3),
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_disputes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "jastip_payouts" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "jastiper_id" TEXT NOT NULL,
    "nominal" INTEGER NOT NULL,
    "biaya_transfer" INTEGER NOT NULL DEFAULT 0,
    "rekening_bank" TEXT,
    "rekening_nomor" TEXT,
    "rekening_atas_nama" TEXT,
    "status" TEXT NOT NULL DEFAULT 'antri',
    "idempotency_key" TEXT NOT NULL,
    "dibayar_at" TIMESTAMP(3),
    "dibayar_oleh" TEXT,
    "referensi" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jastip_payouts_pkey" PRIMARY KEY ("id")
);

-- Indeks unik (idempotensi & satu entitas aktif)
CREATE UNIQUE INDEX "jastiper_profiles_user_id_key" ON "jastiper_profiles"("user_id");
CREATE UNIQUE INDEX "jastip_offers_order_id_version_key" ON "jastip_offers"("order_id", "version");
CREATE UNIQUE INDEX "jastip_orders_invoice_key" ON "jastip_orders"("invoice");
CREATE UNIQUE INDEX "jastip_orders_idempotency_key_key" ON "jastip_orders"("idempotency_key");
CREATE UNIQUE INDEX "jastip_fund_transactions_order_id_kind_idempotency_key_key" ON "jastip_fund_transactions"("order_id", "kind", "idempotency_key");
CREATE UNIQUE INDEX "jastip_payment_events_external_id_key" ON "jastip_payment_events"("external_id");
CREATE UNIQUE INDEX "jastip_handovers_order_id_key" ON "jastip_handovers"("order_id");
CREATE UNIQUE INDEX "jastip_handovers_idempotency_key_key" ON "jastip_handovers"("idempotency_key");
CREATE UNIQUE INDEX "jastip_payouts_order_id_key" ON "jastip_payouts"("order_id");
CREATE UNIQUE INDEX "jastip_payouts_idempotency_key_key" ON "jastip_payouts"("idempotency_key");
-- Hanya satu Bukti Beli aktif per order; versi lama ditandai 'diganti' (RC-05).
CREATE UNIQUE INDEX "jastip_proofs_idempotency_key_key" ON "jastip_proofs"("idempotency_key");
CREATE UNIQUE INDEX "jastip_proofs_satu_aktif_per_order" ON "jastip_proofs"("order_id") WHERE "status" = 'aktif';
-- Hanya satu sengketa terbuka per order (RC-06/RC-07).
CREATE UNIQUE INDEX "jastip_disputes_idempotency_key_key" ON "jastip_disputes"("idempotency_key");
CREATE UNIQUE INDEX "jastip_disputes_satu_terbuka_per_order" ON "jastip_disputes"("order_id") WHERE "status" = 'terbuka';

-- Indeks baca
CREATE INDEX "jastiper_profiles_status_idx" ON "jastiper_profiles"("status");
CREATE INDEX "jastip_offers_jenis_status_created_at_idx" ON "jastip_offers"("jenis", "status", "created_at" DESC);
CREATE INDEX "jastip_offers_tenggat_slot_idx" ON "jastip_offers"("tenggat_slot");
CREATE INDEX "jastip_orders_status_created_at_idx" ON "jastip_orders"("status", "created_at" DESC);
CREATE INDEX "jastip_orders_jastiper_id_status_idx" ON "jastip_orders"("jastiper_id", "status");
CREATE INDEX "jastip_orders_pemesan_id_status_idx" ON "jastip_orders"("pemesan_id", "status");
CREATE INDEX "jastip_fund_transactions_order_id_created_at_idx" ON "jastip_fund_transactions"("order_id", "created_at" DESC);
CREATE INDEX "jastip_payment_events_order_id_idx" ON "jastip_payment_events"("order_id");
CREATE INDEX "jastip_proofs_order_id_status_idx" ON "jastip_proofs"("order_id", "status");
CREATE INDEX "jastip_proof_access_proof_id_created_at_idx" ON "jastip_proof_access"("proof_id", "created_at" DESC);
CREATE INDEX "jastip_disputes_status_created_at_idx" ON "jastip_disputes"("status", "created_at");
CREATE INDEX "jastip_disputes_order_id_idx" ON "jastip_disputes"("order_id");
CREATE INDEX "jastip_payouts_status_idx" ON "jastip_payouts"("status");

-- ForeignKey
ALTER TABLE "jastip_offers" ADD CONSTRAINT "jastip_offers_jastiper_id_fkey" FOREIGN KEY ("jastiper_id") REFERENCES "jastiper_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "jastip_offers" ADD CONSTRAINT "jastip_offers_pemesan_id_fkey" FOREIGN KEY ("pemesan_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "jastip_offers" ADD CONSTRAINT "jastip_offers_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "jastip_orders" ADD CONSTRAINT "jastip_orders_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "jastip_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_orders" ADD CONSTRAINT "jastip_orders_pemesan_id_fkey" FOREIGN KEY ("pemesan_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_orders" ADD CONSTRAINT "jastip_orders_jastiper_id_fkey" FOREIGN KEY ("jastiper_id") REFERENCES "jastiper_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_fund_transactions" ADD CONSTRAINT "jastip_fund_transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_payment_events" ADD CONSTRAINT "jastip_payment_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_proofs" ADD CONSTRAINT "jastip_proofs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_proofs" ADD CONSTRAINT "jastip_proofs_jastiper_id_fkey" FOREIGN KEY ("jastiper_id") REFERENCES "jastiper_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_proof_access" ADD CONSTRAINT "jastip_proof_access_proof_id_fkey" FOREIGN KEY ("proof_id") REFERENCES "jastip_proofs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "jastip_proof_access" ADD CONSTRAINT "jastip_proof_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "jastip_handovers" ADD CONSTRAINT "jastip_handovers_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "jastip_disputes" ADD CONSTRAINT "jastip_disputes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_disputes" ADD CONSTRAINT "jastip_disputes_pembuka_id_fkey" FOREIGN KEY ("pembuka_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_disputes" ADD CONSTRAINT "jastip_disputes_putus_oleh_fkey" FOREIGN KEY ("putus_oleh") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "jastip_payouts" ADD CONSTRAINT "jastip_payouts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "jastip_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastip_payouts" ADD CONSTRAINT "jastip_payouts_jastiper_id_fkey" FOREIGN KEY ("jastiper_id") REFERENCES "jastiper_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "jastiper_profiles" ADD CONSTRAINT "jastiper_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- TIDAK ADA trigger/foreign key ke wallets, wallet_transactions, wallet_holds, balance, atau topup_orders.
