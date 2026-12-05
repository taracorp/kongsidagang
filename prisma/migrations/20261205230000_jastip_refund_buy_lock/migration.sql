-- Refund berbayar hanya boleh diajukan sebelum Jastiper mulai membeli.
-- Trigger ini memakai kunci baris order yang sama dengan UPDATE transisi beli.
CREATE OR REPLACE FUNCTION "jastip_kunci_order_untuk_refund"() RETURNS trigger AS $$
BEGIN
    PERFORM 1 FROM "jastip_orders" WHERE "id" = NEW."order_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan Jastip tidak ada';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM "jastip_orders"
        WHERE "id" = NEW."order_id"
          AND "status" IN ('menunggu_pembayaran', 'menunggu_pembelian', 'menunggu_persetujuan_harga')
          AND "payout_status" <> 'dicairkan'
    ) THEN
        RAISE EXCEPTION 'Pesanan Jastip sudah mulai dibeli atau ditutup; refund langsung ditolak';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "jastip_payment_intents"
        WHERE "order_id" = NEW."order_id" AND "status" IN ('menyiapkan', 'menunggu')
    ) THEN
        RAISE EXCEPTION 'Tagihan DOKU masih aktif; refund harus menunggu rekonsiliasi';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
