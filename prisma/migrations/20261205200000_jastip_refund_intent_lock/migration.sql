-- Satu kunci baris pesanan untuk pembuatan intent dan pengajuan refund.
-- Kedua trigger berjalan dalam transaksi pemanggil. Ini mencegah cek aplikasi
-- yang sama-sama membaca keadaan lama lalu membuat intent dan refund sekaligus.

CREATE FUNCTION "jastip_kunci_order_untuk_intent"() RETURNS trigger AS $$
BEGIN
    PERFORM 1 FROM "jastip_orders" WHERE "id" = NEW."order_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan Jastip tidak ada';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "jastip_refund_requests" WHERE "order_id" = NEW."order_id"
    ) OR EXISTS (
        SELECT 1 FROM "jastip_orders"
        WHERE "id" = NEW."order_id" AND "payout_status" = 'ditahan'
    ) THEN
        RAISE EXCEPTION 'Pesanan Jastip sedang ditinjau untuk refund; tagihan baru ditolak';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "jastip_kunci_order_untuk_intent"
BEFORE INSERT ON "jastip_payment_intents"
FOR EACH ROW EXECUTE FUNCTION "jastip_kunci_order_untuk_intent"();

CREATE FUNCTION "jastip_kunci_order_untuk_refund"() RETURNS trigger AS $$
BEGIN
    PERFORM 1 FROM "jastip_orders" WHERE "id" = NEW."order_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan Jastip tidak ada';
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

CREATE TRIGGER "jastip_kunci_order_untuk_refund"
BEFORE INSERT ON "jastip_refund_requests"
FOR EACH ROW EXECUTE FUNCTION "jastip_kunci_order_untuk_refund"();
