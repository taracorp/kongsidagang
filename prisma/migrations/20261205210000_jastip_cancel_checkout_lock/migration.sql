-- Tutup balapan pembatalan tanpa dana versus pembuatan Checkout DOKU nyata.
-- Trigger intent dan trigger transisi status sama-sama menunggu kunci baris order.

CREATE OR REPLACE FUNCTION "jastip_kunci_order_untuk_intent"() RETURNS trigger AS $$
BEGIN
    PERFORM 1 FROM "jastip_orders" WHERE "id" = NEW."order_id" FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan Jastip tidak ada';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "jastip_refund_requests" WHERE "order_id" = NEW."order_id"
    ) OR EXISTS (
        SELECT 1 FROM "jastip_orders"
        WHERE "id" = NEW."order_id"
          AND ("payout_status" = 'ditahan' OR "status" IN ('batal_refund', 'batal_sengketa'))
    ) THEN
        RAISE EXCEPTION 'Pesanan Jastip batal atau sedang ditinjau untuk refund; tagihan baru ditolak';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "jastip_tolak_batal_dengan_checkout_nyata"() RETURNS trigger AS $$
BEGIN
    IF NEW."status" = 'batal_refund'
       AND OLD."status" IS DISTINCT FROM NEW."status"
       AND EXISTS (
           SELECT 1 FROM "jastip_payment_intents"
           WHERE "order_id" = NEW."id" AND "provider_request_id" IS NOT NULL
       )
    THEN
        RAISE EXCEPTION 'Checkout DOKU pernah dibuat; status provider harus direkonsiliasi sebelum batal';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "jastip_tolak_batal_dengan_checkout_nyata"
BEFORE UPDATE OF "status" ON "jastip_orders"
FOR EACH ROW EXECUTE FUNCTION "jastip_tolak_batal_dengan_checkout_nyata"();
