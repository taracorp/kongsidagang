-- Larangan batal langsung berlaku ketika belum ada dana yang diterima.
-- Refund berbayar sandbox boleh menutup pesanan atomik; refund uang nyata
-- tetap diblokir oleh domain sampai bukti penyedia/rekonsiliasi tersedia.
CREATE OR REPLACE FUNCTION "jastip_tolak_batal_dengan_checkout_nyata"() RETURNS trigger AS $$
BEGIN
    IF NEW."status" = 'batal_refund'
       AND OLD."status" IS DISTINCT FROM NEW."status"
       AND OLD."dana_ditahan" = 0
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
