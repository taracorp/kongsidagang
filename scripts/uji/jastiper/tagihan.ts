// Uji integrasi pembayaran Jastiper BERBASIS DB (Phase B):
//   - invoice per pesanan (pokok / tambahan), nominal dihitung server
//   - notifikasi DOKU yang sudah lolos tanda tangan: nominal, idempotensi, status
//   - refund satu tindakan & gate pencairan (D5 = Rp2.500 sejak 5 Des 2026)
//
//   npx tsx --conditions=react-server scripts/uji/jastiper/tagihan.ts
//
// TIDAK memanggil DOKU asli dan TIDAK memakai uang nyata: driver tiruan (DOKU_MOCK).

import { config } from "dotenv";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";
process.env.DOKU_MOCK = "true";
delete process.env.JASTIPER_GATE_DITANDATANGANI;

// Impor DB/domain HARUS dinamis: impor statis dievaluasi sebelum dotenv memuat DATABASE_URL.

const ids = ["uji-tgh-p1", "uji-tgh-j1", "uji-tgh-j2", "uji-tgh-admin"];
const [P1, J1, J2, ADM] = ids;
const pre = "uji-tgh-";

let gagal = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) gagal++; };
const tolak = async (fn: () => Promise<unknown>, pola: RegExp, m: string) => {
  let pesan = "";
  try { await fn(); } catch (e) { pesan = e instanceof Error ? e.message : String(e); }
  ok(pola.test(pesan), `${m} → "${pesan.slice(0, 90)}"`);
};

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  const {
    buatTagihanJastip, invoiceTagihan, nominalTagihan, prosesNotifikasiJastip, uraiInvoice,
  } = await import("@/lib/domain/jastiper/tagihan");
  const { gateDitandatangani, sudahDiputus, angka } = await import("@/lib/domain/jastiper/aturan");
  const { siapkanReleaseIntent, siapkanReleasePesanan, kirimReleaseTercatat } = await import(
    "@/lib/domain/jastiper/release"
  );

  async function bersih() {
  const orders = await jdb.jastipOrder.findMany({ where: { pemesan_id: P1 } });
  for (const o of orders) {
    await jdb.jastipProofAccess.deleteMany({ where: { proof: { order_id: o.id } } });
    await jdb.jastipProof.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipDispute.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipHandover.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipSettlementRelease.deleteMany({ where: { intent: { order_id: o.id } } });
    await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipPaymentEvent.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipPayout.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipFundTransaction.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipOrder.deleteMany({ where: { id: o.id } });
  }
  await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: { in: ids } } });
  await jdb.jastiperProfile.deleteMany({ where: { user_id: { in: [J1, J2] } } });
  await jdb.staffRole.deleteMany({ where: { user_id: ADM } });
  await jdb.user.deleteMany({ where: { id: { in: ids } } });
  }

  await bersih();
  for (const id of ids) await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
  await jdb.staffRole.create({ data: { user_id: ADM, role: "admin" } });
  await jdb.jastiperProfile.create({ data: { user_id: J1, status: "aktif" } });
  await jdb.jastiperProfile.create({ data: { user_id: J2, status: "aktif" } });

  const buatOrder = async (idem: string) => {
    const offer = await J.buatOpenJastip(J1, {
      judul: "Barang uji Tagihan", foto_url: "/uploads/uji.jpg", kuota: 2,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    });
    const { order } = await J.terimaPenawaran(P1, offer.id, idem);
    return { offer, order };
  };

  try {
    // ---------- fungsi murni ----------
    ok(uraiInvoice("JT-ABC")?.jenis === "pokok" && uraiInvoice("JT-ABC")?.invoicePokok === "JT-ABC", "uraiInvoice: pokok");
    ok(uraiInvoice("JT-ABC-T")?.jenis === "tambahan" && uraiInvoice("JT-ABC-T")?.invoicePokok === "JT-ABC", "uraiInvoice: tambahan");
    ok(uraiInvoice("KD-BLJ-1") === null, "uraiInvoice: bukan Jastiper → null");

    const { offer, order } = await buatOrder(`${pre}o1`);
    ok(nominalTagihan(order, offer, "pokok") === offer.total, "nominal pokok = total snapshot penawaran");
    ok(
      invoiceTagihan(order, "tambahan") === `${order.invoice}-T${order.offer_version}`,
      "invoice tambahan = <invoice>-T<offer_version>",
    );

    // Saklar mock global pada server produksi tidak boleh membuat invoice Jastiper tiruan.
    const envUji = process.env as Record<string, string | undefined>;
    const nodeEnvLama = envUji.NODE_ENV;
    const izinMockLama = process.env.IZINKAN_MOCK;
    envUji.NODE_ENV = "production";
    process.env.IZINKAN_MOCK = "true";
    try {
      await tolak(
        () => buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: P1 }),
        /Pembayaran tiruan Jastiper tidak tersedia di produksi/i,
        "checkout produksi menolak driver tiruan meski mock global diizinkan",
      );
      ok((await jdb.jastipPaymentIntent.count({ where: { order_id: order.id } })) === 0,
        "driver tiruan produksi ditolak sebelum invoice DB dibuat");
    } finally {
      if (nodeEnvLama === undefined) delete envUji.NODE_ENV; else envUji.NODE_ENV = nodeEnvLama;
      if (izinMockLama === undefined) delete process.env.IZINKAN_MOCK; else process.env.IZINKAN_MOCK = izinMockLama;
    }

    // ---------- checkout DB ----------
    await tolak(
      () => buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: J2 }),
      /Hanya pemesan/i, "checkout menolak bukan pemesan",
    );

    const t = await buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: P1 });
    ok(t.invoice === order.invoice, "checkout memakai invoice pesanan (bukan dibuat klien)");
    ok(t.amount === offer.total, "checkout: nominal dari server = total snapshot");
    ok(t.driver === "tiruan", "checkout memakai driver DOKU (tiruan saat uji)");
    ok(t.url.length > 0, "checkout mengembalikan URL bayar");

    // Gate nyata: driver DOKU asli + G5 belum ditandatangani → ditolak SEBELUM jaringan.
    const lamaId = process.env.DOKU_CLIENT_ID;
    const lamaSecret = process.env.DOKU_SECRET_KEY;
    process.env.DOKU_MOCK = "false";
    process.env.DOKU_CLIENT_ID = "uji-client";
    process.env.DOKU_SECRET_KEY = "uji-secret";
    await tolak(
      () => buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: P1 }),
      /gate produksi|belum ditandatangani/i, "checkout nyata diblokir gate G5",
    );
    process.env.DOKU_MOCK = "true";
    if (lamaId === undefined) delete process.env.DOKU_CLIENT_ID; else process.env.DOKU_CLIENT_ID = lamaId;
    if (lamaSecret === undefined) delete process.env.DOKU_SECRET_KEY; else process.env.DOKU_SECRET_KEY = lamaSecret;

    // Notifikasi DOKU nyata harus membawa original_request_id Checkout yang sama.
    // Header Request-Id notifikasi boleh berbeda pada setiap kiriman.
    const checkoutAsal = `${pre}checkout-asal-1`;
    await jdb.jastipPaymentIntent.update({
      where: { id: t.intentId }, data: { provider_request_id: checkoutAsal },
    });
    const asalSalah = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: t.bruto, status: "SUCCESS",
      externalId: `${pre}evt-asal-salah`, originalRequestId: `${pre}checkout-lain`,
    });
    ok(asalSalah === "ditolak", "Request-Id transaksi asal yang berbeda ditolak");
    const auditAsalSalah = await jdb.jastipPaymentEvent.findUnique({
      where: { external_id: `${pre}evt-asal-salah` },
    });
    ok(auditAsalSalah?.status === "ditolak", "Request-Id asal salah tercatat untuk investigasi");
    const asalKosong = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: t.bruto, status: "FAILED", externalId: `${pre}evt-asal-kosong`,
    });
    ok(asalKosong === "ditolak", "notifikasi tanpa Request-Id transaksi asal tidak membatalkan intent");
    const auditAsalKosong = await jdb.jastipPaymentEvent.findUnique({
      where: { external_id: `${pre}evt-asal-kosong` },
    });
    ok(auditAsalKosong?.status === "ditolak", "Request-Id asal kosong tercatat untuk investigasi");
    const nominalRusak = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: 3_000_000_000, status: "FAILED",
      externalId: `${pre}evt-nominal-rusak`, originalRequestId: checkoutAsal,
    });
    ok(nominalRusak === "ditolak", "nominal callback di luar INTEGER DB ditolak tanpa 500");
    const auditNominalRusak = await jdb.jastipPaymentEvent.findUnique({
      where: { external_id: `${pre}evt-nominal-rusak` },
    });
    ok(auditNominalRusak?.status === "ditolak" && auditNominalRusak.amount === 0,
      "nominal callback rusak tercatat aman tanpa membatalkan intent");
    const gagalTanpaNominal = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: 0, status: "FAILED",
      externalId: `${pre}evt-gagal-nol`, originalRequestId: checkoutAsal,
    });
    ok(gagalTanpaNominal === "gagal", "callback FAILED tanpa nominal dicatat tetapi tidak dipercaya membatalkan");
    const intentSetelahGagalNol = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: t.intentId } });
    ok(intentSetelahGagalNol.status === "menunggu", "FAILED nominal nol tidak menutup invoice yang masih mungkin dibayar");
    const auditGagalNol = await jdb.jastipPaymentEvent.findUnique({
      where: { external_id: `${pre}evt-gagal-nol` },
    });
    ok(auditGagalNol?.amount === 0 && auditGagalNol.status === "ditolak",
      "audit FAILED nol mencatat nominal callback sebenarnya, bukan bruto invoice");

    // ---------- notifikasi: nominal salah ----------
    const hasilSalah = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: offer.total - 1, status: "SUCCESS", externalId: `${pre}evt-salah`,
      originalRequestId: checkoutAsal,
    });
    ok(hasilSalah === "ditolak", "nominal kurang → ditolak");
    let o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(o.status === J.STATUS.menunggu_pembayaran && o.dibayar === 0, "nominal salah tidak mengubah pesanan");
    const evtSalah = await jdb.jastipPaymentEvent.findUnique({ where: { external_id: `${pre}evt-salah` } });
    ok(evtSalah?.status === "ditolak", "nominal salah tercatat di audit event");

    // ---------- notifikasi: lunas ----------
    const hasilLunas = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: t.bruto, status: "SUCCESS", externalId: `${pre}evt-1`,
      originalRequestId: checkoutAsal,
    });
    ok(hasilLunas === "lunas", "nominal tepat → lunas");
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(o.status === J.STATUS.menunggu_pembelian, "pesanan lanjut ke menunggu_pembelian");
    ok(o.dibayar === offer.total && o.dana_ditahan === offer.total, "dana ditahan = total");

    const ledger1 = await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } });
    ok(
      ledger1.filter((r) => r.kind === J.JENIS_LEDGER.masuk).length === 1 &&
        ledger1.filter((r) => r.kind === J.JENIS_LEDGER.ditahan).length === 1,
      "ledger: satu baris masuk + satu baris ditahan",
    );

    // ---------- idempotensi replay ----------
    const ulang = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: t.bruto, status: "SUCCESS", externalId: `${pre}evt-1`,
      originalRequestId: checkoutAsal,
    });
    ok(ulang === "sudah", "replay external_id sama → sudah");
    const ledger2 = await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } });
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(ledger2.length === ledger1.length && o.dibayar === offer.total, "replay tidak menggandakan dana");

    // ---------- notifikasi: gagal ----------
    const gagalNotif = await prosesNotifikasiJastip({
      invoice: order.invoice, amount: t.bruto, status: "FAILED", externalId: `${pre}evt-gagal`,
      originalRequestId: checkoutAsal,
    });
    ok(gagalNotif === "sudah", "FAILED setelah lunas tidak menurunkan status intent");
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(o.dibayar === offer.total && o.dana_ditahan === offer.total, "notifikasi gagal tidak menyentuh dana");

    // ---------- invoice tanpa intent ditolak (notifikasi wajib cocok intent) ----------
    const salahTahap = await prosesNotifikasiJastip({
      invoice: `${order.invoice}-T`, amount: 5_000, status: "SUCCESS", externalId: `${pre}evt-t`,
    });
    ok(salahTahap === "tidak_dikenal", "invoice tambahan tanpa intent → tidak dikenal (bukan 500)");

    // ---------- refund ----------
    await tolak(
      () => J.tandaiStokHabisAtauRefund(order.id, "Uji batal sendiri", `${pre}refund-sendiri`, "admin", P1),
      /miliknya sendiri/i, "refund: pengurus pemesan tidak boleh membatalkan pesanannya sendiri",
    );
    await tolak(
      () => J.tandaiStokHabisAtauRefund(order.id, "Uji batal sendiri", `${pre}refund-mitra`, "admin", J1),
      /miliknya sendiri/i, "refund: pengurus Jastiper tidak boleh membatalkan pesanannya sendiri",
    );
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(o.status === J.STATUS.menunggu_pembelian && o.dana_ditahan === offer.total,
      "refund: dua penolakan konflik kepentingan tidak mengubah status atau dana");
    const refund = await J.refundSatuTindakan(
      jdb, await J.ambilOrder(jdb, order.id), "Uji refund", "admin", `${pre}refund`,
    );
    ok(refund === "batal", "refund satu tindakan berhasil");
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(o.status === J.STATUS.batal_refund && o.dana_ditahan === 0, "refund: status batal & dana ditahan 0");
    const ledgerRefund = await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } });
    ok(ledgerRefund.some((r) => r.kind === J.JENIS_LEDGER.dikembalikan), "ledger mencatat dana dikembalikan");

    // ---------- pencairan & gate bisnis ----------
    await tolak(
      () => J.ajukanPencairan({ order_id: order.id, jastiperUserId: J1, bank: "BCA", nomor: "123", atas_nama: "Uji", idem: `${pre}cair` }),
      /belum selesai/i, "pencairan ditolak sebelum pesanan selesai",
    );
    ok(sudahDiputus("D5") === true && angka("D5") === 2_500, "D5 biaya transfer pencairan = Rp2.500 (keputusan Tara 5 Des 2026)");
    ok(gateDitandatangani() === false, "gate G5 belum ditandatangani di lingkungan ini");

    // ---------- pencairan: hak mitra ≠ seluruh hold; ledger tertutup penuh ----------
    const { offer: offer2, order: order2 } = await buatOrder(`${pre}o2`);
    const t2 = await buatTagihanJastip({ orderId: order2.id, jenis: "pokok", pemesanUserId: P1 });
    ok(
      (await prosesNotifikasiJastip({
        invoice: t2.invoice, amount: t2.bruto, status: "SUCCESS", externalId: `${pre}evt-2`,
      })) === "lunas",
      "pencairan: pesanan kedua lunas",
    );
    await jdb.jastipOrder.update({
      where: { id: order2.id },
      data: { status: J.STATUS.selesai, selesai_at: new Date() },
    });
    const o2 = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order2.id } });
    const hakMitra = offer2.harga_barang + offer2.jasa_jastiper + offer2.ongkir;
    ok(o2.dana_ditahan === offer2.total && offer2.total === hakMitra + offer2.biaya_layanan,
      "pencairan: hold = hak mitra + Biaya Layanan (tanpa biaya DOKU di snapshot)");

    const payout = await J.ajukanPencairan({
      order_id: order2.id, jastiperUserId: J1, bank: "BCA", nomor: "123", atas_nama: "Uji",
      idem: `${pre}cair2`,
    });
    ok(payout.nominal === hakMitra - 2_500,
      "pencairan: nominal mitra = harga+jasa+ongkir − D5 Rp2.500");
    ok(payout.nominal < o2.dana_ditahan && payout.nominal !== o2.dana_ditahan,
      "pencairan: nominal mitra BUKAN seluruh dana ditahan");
    ok(payout.biaya_transfer === 2_500, "pencairan: biaya transfer D5 tercatat Rp2.500");

    // Request-Id Checkout asli dibekukan sebelum menyiapkan satu release per intent.
    await jdb.jastipPaymentIntent.update({
      where: { id: t2.intentId }, data: { provider_request_id: `${pre}checkout-2` },
    });
    await tolak(
      () => siapkanReleaseIntent(t2.intentId, "SBA-UJI-KONGSI", J1),
      /miliknya sendiri/i, "release: pengurus penerima tidak dapat melepas dananya sendiri",
    );
    const siap = await siapkanReleaseIntent(t2.intentId, "SBA-UJI-KONGSI", ADM);
    ok(siap.baru && siap.release.status === "disiapkan" && siap.release.checkout_request_id === `${pre}checkout-2`,
      "release: Request-Id asli dan identitas invoice tersimpan sebelum HTTP");
    const ulangRelease = await siapkanReleaseIntent(t2.intentId, "SBA-UJI-KONGSI", ADM);
    ok(!ulangRelease.baru && ulangRelease.release.request_id === siap.release.request_id,
      "release: satu intent mempertahankan Request-Id saat diulang");
    await tolak(
      () => siapkanReleaseIntent(t2.intentId, "SBA-REKENING-LAIN", ADM),
      /berbeda rekening/i, "release: rekening tujuan tidak boleh diubah saat diulang",
    );
    await tolak(
      () => jdb.jastipSettlementRelease.update({
        where: { id: siap.release.id }, data: { request_id: "release-id-lain" },
      }),
      /Identitas release DOKU tidak boleh diubah/i, "release: trigger DB membekukan Request-Id",
    );
    let jumlahKirim = 0;
    const driverRelease = {
      nama: "doku" as const,
      async buatCheckout() { throw new Error("Tidak dipakai dalam uji release."); },
      async cekStatus() { return { status: "PENDING" as const, amount: null, channel: null }; },
      async lepasSettlement(i: import("@/lib/payment/doku").ReleaseSettlementInput) {
        jumlahKirim++;
        ok(i.requestId === siap.release.request_id && i.originalRequestId === `${pre}checkout-2` &&
          i.amount === t2.bruto, "release: HTTP memakai identitas dan bruto yang dibekukan DB");
        return { settlementDate: "2026-12-06", settlementAmount: t2.bruto - 4_000, requestId: i.requestId };
      },
    };
    const diterima = await kirimReleaseTercatat(siap.release.id, ADM, driverRelease);
    ok(diterima.status === "diterima" && jumlahKirim === 1,
      "release: respons provider mengubah status menjadi diterima sekali");
    await tolak(
      () => kirimReleaseTercatat(siap.release.id, ADM, driverRelease),
      /sudah dikirim/i, "release: klik ulang tidak memanggil provider lagi",
    );
    ok(jumlahKirim === 1, "release: jumlah panggilan provider tetap satu");

    // Timeout: klaim tercatat sebelum jaringan, lalu tetap tidak pasti dan tidak di-retry.
    const { order: order3 } = await buatOrder(`${pre}o3`);
    const t3 = await buatTagihanJastip({ orderId: order3.id, jenis: "pokok", pemesanUserId: P1 });
    await prosesNotifikasiJastip({ invoice: t3.invoice, amount: t3.bruto, status: "SUCCESS", externalId: `${pre}evt-3` });
    await jdb.jastipOrder.update({ where: { id: order3.id }, data: { status: J.STATUS.selesai, selesai_at: new Date() } });
    await J.ajukanPencairan({ order_id: order3.id, jastiperUserId: J1, bank: "BCA", nomor: "123", atas_nama: "Uji", idem: `${pre}cair3` });
    await jdb.jastipPaymentIntent.update({ where: { id: t3.intentId }, data: { provider_request_id: `${pre}checkout-3` } });
    const siap3 = await siapkanReleaseIntent(t3.intentId, "SBA-UJI-KONGSI", ADM);
    let timeoutCalls = 0;
    const driverTimeout = { ...driverRelease, async lepasSettlement() { timeoutCalls++; throw new Error("timeout uji"); } };
    await tolak(
      () => kirimReleaseTercatat(siap3.release.id, ADM, driverTimeout),
      /berstatus tidak pasti/i, "release: timeout tidak diklaim berhasil",
    );
    ok((await jdb.jastipSettlementRelease.findUniqueOrThrow({ where: { id: siap3.release.id } })).status === "tidak_pasti",
      "release: timeout tersimpan sebagai tidak pasti");
    await tolak(
      () => kirimReleaseTercatat(siap3.release.id, ADM, driverTimeout),
      /berstatus tidak pasti/i, "release: retry otomatis setelah timeout ditolak",
    );
    ok(timeoutCalls === 1, "release: provider tidak dipanggil ulang setelah timeout");

    // Negatif: Jastiper lain / bukan Jastiper tidak boleh memakai order_id yang diketahui
    // untuk membaca payout lama (rekening bank) lewat jalur idempotensi.
    await tolak(
      () => J.ajukanPencairan({
        order_id: order2.id, jastiperUserId: J2, bank: "BCA", nomor: "999", atas_nama: "Orang Lain",
        idem: `${pre}cair2-orang-lain`,
      }),
      /Hanya Jastiper pemilik/i, "pencairan: Jastiper lain ditolak sebelum payout lama dikembalikan",
    );
    await tolak(
      () => J.ajukanPencairan({
        order_id: order2.id, jastiperUserId: P1, bank: "BCA", nomor: "999", atas_nama: "Pemesan",
        idem: `${pre}cair2-bukan-jastiper`,
      }),
      /Hanya Jastiper pemilik/i, "pencairan: bukan Jastiper ditolak sebelum payout lama dikembalikan",
    );

    // Referensi transfer wajib: jangan menandai lunas tanpa jejak referensi bank.
    await tolak(
      () => J.tandaiCair(payout.id, ADM, "   ", `${pre}cair2-bayar-kosong`),
      /Referensi transfer/i, "pencairan: referensi transfer kosong ditolak",
    );
    const payoutMasihAntri = await jdb.jastipPayout.findUniqueOrThrow({ where: { id: payout.id } });
    ok(payoutMasihAntri.status === "antri" && payoutMasihAntri.referensi === null,
      "pencairan: payout tetap antri setelah referensi kosong ditolak");

    await tolak(
      () => J.tandaiCair(payout.id, J1, "REF-MILIK-SENDIRI", `${pre}cair2-sendiri`),
      /miliknya sendiri/i, "pencairan: pengurus penerima tidak dapat menandai payout sendiri dibayar",
    );
    ok((await jdb.jastipPayout.findUniqueOrThrow({ where: { id: payout.id } })).status === "antri",
      "pencairan: payout tetap antri sesudah tinjauan diri ditolak");

    const dibayar = await J.tandaiCair(payout.id, ADM, "REF-UJI-2", `${pre}cair2-bayar`);
    ok(dibayar.status === "dibayar", "pencairan: admin menandai transfer selesai");
    const o2akhir = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order2.id } });
    ok(o2akhir.payout_status === "dicairkan" && o2akhir.dana_ditahan === 0,
      "pencairan: status dicairkan & hold order 0");

    const ledgerCair = await jdb.jastipFundTransaction.findMany({ where: { order_id: order2.id } });
    const jumlahDengan = (kind: string) =>
      ledgerCair.filter((r) => r.kind === kind).reduce((n, r) => n + r.amount, 0);
    ok(jumlahDengan(J.JENIS_LEDGER.dicairkan) === payout.nominal,
      "ledger: 'dicairkan' hanya nominal mitra, bukan seluruh hold");
    ok(jumlahDengan(J.JENIS_LEDGER.biaya_transfer) === 2_500,
      "ledger: biaya_transfer D5 dilepas dari hold, bukan diklaim ke mitra");
    ok(jumlahDengan(J.JENIS_LEDGER.biaya_layanan) === offer2.biaya_layanan,
      "ledger: Biaya Layanan (+PPN) menjadi hak Kongsi");
    ok((await J.saldoDanaJastip(jdb, order2.id)) === 0,
      "ledger: hold tertutup penuh (saldo ledger 0)");

    const jumlahBaris = ledgerCair.length;
    await J.tandaiCair(payout.id, ADM, "REF-UJI-2", `${pre}cair2-bayar`);
    const ledgerUlang = await jdb.jastipFundTransaction.findMany({ where: { order_id: order2.id } });
    ok(ledgerUlang.length === jumlahBaris && (await J.saldoDanaJastip(jdb, order2.id)) === 0,
      "pencairan: replay tandaiCair idempoten, ledger tidak berganda");

    // Dua kenaikan harga: tambahan T2 tidak boleh melunasi T3, dan persetujuan
    // untuk T2 tidak boleh diwariskan ke versi harga T3.
    const { order: order4 } = await buatOrder(`${pre}o4`);
    const pokok4 = await buatTagihanJastip({ orderId: order4.id, jenis: "pokok", pemesanUserId: P1 });
    await prosesNotifikasiJastip({ invoice: pokok4.invoice, amount: pokok4.bruto, status: "SUCCESS", externalId: `${pre}evt-4-pokok` });
    await J.ajukanHarga(order4.id, J1, { harga_barang: 106_000, jasa_jastiper: 10_000 }, "Harga kasir naik pertama", `${pre}harga-4a`);
    ok((await J.setujuiHarga(order4.id, P1, `${pre}setuju-4a`)).status === "menunggu_pembayaran_tambahan",
      "harga T2: menunggu tambahan pertama");
    const tambah4a = await buatTagihanJastip({ orderId: order4.id, jenis: "tambahan", pemesanUserId: P1 });
    ok(tambah4a.neto === 6_000, "harga T2: tambahan tepat Rp6.000");
    await prosesNotifikasiJastip({ invoice: tambah4a.invoice, amount: tambah4a.bruto, status: "SUCCESS", externalId: `${pre}evt-4-t2` });
    let o4 = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order4.id } });
    ok(o4.status === J.STATUS.menunggu_pembelian && o4.dana_ditahan === 120_000 && o4.tambahan_dibayar === 6_000,
      "harga T2: dana tertahan tepat setelah tambahan pertama");
    ok((await J.tagihanJastip(order4.id)).sisa === 0 && (await J.tagihanJastip(order4.id)).tambahan === 0,
      "harga T2: status tagihan tidak menagih ulang tambahan yang sudah lunas");
    await J.ajukanHarga(order4.id, J1, { harga_barang: 109_000, jasa_jastiper: 10_000 }, "Harga kasir naik kedua", `${pre}harga-4b`);
    o4 = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order4.id } });
    ok(o4.setuju_harga_at === null && o4.status === J.STATUS.menunggu_persetujuan_harga,
      "harga T3: persetujuan T2 tidak diwariskan");
    ok((await J.tagihanJastip(order4.id)).tambahan === 3_000,
      "harga T3: status tagihan menampilkan Rp3.000, bukan mengurangi tambahan kumulatif");
    ok((await J.setujuiHarga(order4.id, P1, `${pre}setuju-4b`)).status === "menunggu_pembayaran_tambahan",
      "harga T3: tambahan lama Rp6.000 tidak melunasi kenaikan baru Rp3.000");
    const tambah4b = await buatTagihanJastip({ orderId: order4.id, jenis: "tambahan", pemesanUserId: P1 });
    ok(tambah4b.neto === 3_000, "harga T3: tambahan baru tepat Rp3.000");
    await prosesNotifikasiJastip({ invoice: tambah4b.invoice, amount: tambah4b.bruto, status: "SUCCESS", externalId: `${pre}evt-4-t3` });
    o4 = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order4.id } });
    ok(o4.status === J.STATUS.menunggu_pembelian && o4.dana_ditahan === 123_000 && o4.total_dana === 123_000,
      "harga T3: baru lanjut setelah dana penuh Rp123.000 tertahan");
    await J.ajukanHarga(order4.id, J1, { harga_barang: 111_000, jasa_jastiper: 10_000 }, "Harga kasir naik ketiga", `${pre}harga-4c`);
    const tambah4c = await buatTagihanJastip({ orderId: order4.id, jenis: "tambahan", pemesanUserId: P1 });
    ok(tambah4c.neto === 2_000, "harga T4: tambahan ketiga Rp2.000");
    await prosesNotifikasiJastip({ invoice: tambah4c.invoice, amount: tambah4c.bruto, status: "SUCCESS", externalId: `${pre}evt-4-t4` });
    o4 = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order4.id } });
    ok(o4.status === J.STATUS.menunggu_persetujuan_harga && o4.setuju_harga_at === null && o4.dana_ditahan === 125_000,
      "harga T4: bayar sebelum setuju tetap menunggu persetujuan baru");
    ok((await J.tagihanJastip(order4.id)).tambahan === 0,
      "harga T4: status tagihan tidak meminta pembayaran kedua setelah dana tertahan");
    ok((await J.setujuiHarga(order4.id, P1, `${pre}setuju-4c`)).status === "disetujui",
      "harga T4: baru lanjut setelah pemesan menyetujui versi yang sudah lunas");

    // ---------- release SELURUH pesanan: pokok + semua tambahan, atomik & idempoten ----------
    // order4 sudah lunas pokok + T2 + T3 + T4. Selesaikan dan antrikan payout seperti alur nyata.
    await jdb.jastipOrder.update({
      where: { id: order4.id }, data: { status: J.STATUS.selesai, selesai_at: new Date() },
    });
    await J.ajukanPencairan({
      order_id: order4.id, jastiperUserId: J1, bank: "BCA", nomor: "456", atas_nama: "Uji",
      idem: `${pre}cair4`,
    });

    // Tambahan yang sudah mati (attempt gagal) tidak boleh memblokir release dan tidak boleh dilepas.
    await jdb.jastipPaymentIntent.create({ data: {
      invoice: `${tambah4a.invoice}-A2`, order_id: order4.id, jenis: "tambahan", offer_version: 2,
      attempt: 2, metode: "QRIS", neto_dana: 6_000, biaya_doku: 0, bruto: 6_000, status: "batal",
      expires_at: new Date(Date.now() + 60_000),
    } });

    const semuaIntent4 = await jdb.jastipPaymentIntent.findMany({ where: { order_id: order4.id } });
    const lunas4 = semuaIntent4.filter((intent) => intent.status === "lunas");
    ok(lunas4.length === 4, "release seluruh: empat invoice lunas (pokok + T2 + T3 + T4)");
    ok(semuaIntent4.some((intent) => intent.status === "batal"),
      "release seluruh: ada attempt batal yang harus diabaikan, bukan ditolak");

    await tolak(
      () => siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", ADM),
      /Request-Id/i,
      "release seluruh: invoice lunas tanpa Request-Id Checkout menolak seluruh persiapan",
    );
    ok((await jdb.jastipSettlementRelease.count({ where: { intent: { order_id: order4.id } } })) === 0,
      "release seluruh: penolakan tidak meninggalkan release sebagian");

    const checkout4 = new Map<string, string>([
      [pokok4.invoice, `${pre}checkout-4-pokok`],
      [tambah4a.invoice, `${pre}checkout-4-t2`],
      [tambah4b.invoice, `${pre}checkout-4-t3`],
      [tambah4c.invoice, `${pre}checkout-4-t4`],
    ]);
    for (const intent of lunas4) {
      await jdb.jastipPaymentIntent.update({
        where: { id: intent.id }, data: { provider_request_id: checkout4.get(intent.invoice)! },
      });
    }

    await tolak(
      () => siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", J1),
      /miliknya sendiri/i, "release seluruh: pengurus yang juga mitra dilarang",
    );
    await tolak(
      () => siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", P1),
      /miliknya sendiri/i, "release seluruh: pengurus yang juga pemesan dilarang",
    );
    ok((await jdb.jastipSettlementRelease.count({ where: { intent: { order_id: order4.id } } })) === 0,
      "release seluruh: konflik kepentingan tidak membuat release");

    const seluruh = await siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", ADM);
    const petaIntent4 = new Map(lunas4.map((intent) => [intent.invoice, intent]));
    ok(seluruh.baru && seluruh.dibuat === 4 && seluruh.releases.length === 4,
      "release seluruh: empat release dibuat dalam satu persiapan atomik");
    ok(
      JSON.stringify(seluruh.releases.map((r) => r.invoice).sort()) ===
        JSON.stringify([...checkout4.keys()].sort()),
      "release seluruh: pokok dan SETIAP invoice tambahan ikut, tidak ada yang terlewat",
    );
    ok(seluruh.releases.every((r) => {
      const intent = petaIntent4.get(r.invoice);
      return !!intent && r.bruto === intent.bruto &&
        r.checkout_request_id === checkout4.get(intent.invoice) &&
        r.bank_account_id === "SBA-UJI-KONGSI" && r.status === "disiapkan";
    }), "release seluruh: bruto, Request-Id Checkout, rekening, dan status awal per intent benar");

    const ulangSeluruh = await siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", ADM);
    ok(!ulangSeluruh.baru && ulangSeluruh.dibuat === 0 && ulangSeluruh.releases.length === 4,
      "release seluruh: persiapan ulang idempoten, tidak membuat release ganda");
    ok(ulangSeluruh.releases.every((r) => seluruh.releases.some((lama) =>
      lama.id === r.id && lama.request_id === r.request_id)),
      "release seluruh: Request-Id release lama dipertahankan");
    ok((await jdb.jastipSettlementRelease.count({ where: { intent: { order_id: order4.id } } })) === 4,
      "release seluruh: DB tetap berisi empat release, bukan delapan");

    await tolak(
      () => siapkanReleasePesanan(order4.id, "SBA-REKENING-LAIN", ADM),
      /berbeda rekening/i, "release seluruh: rekening tujuan tidak boleh diubah saat diulang",
    );
    ok((await jdb.jastipSettlementRelease.count({ where: {
      intent: { order_id: order4.id }, bank_account_id: "SBA-REKENING-LAIN",
    } })) === 0, "release seluruh: percobaan ganti rekening tidak mengubah baris mana pun");

    // Jalur kirim per intent tidak boleh melewati persiapan seluruh invoice.
    const hilangT4 = seluruh.releases.find((r) => r.invoice === tambah4c.invoice)!;
    const targetT2 = seluruh.releases.find((r) => r.invoice === tambah4a.invoice)!;
    await jdb.jastipSettlementRelease.deleteMany({ where: { id: hilangT4.id } });
    let kirimSaatKurang = 0;
    const driverSaatKurang = {
      nama: "doku" as const,
      async buatCheckout() { throw new Error("Tidak dipakai dalam uji release."); },
      async cekStatus() { return { status: "PENDING" as const, amount: null, channel: null }; },
      async lepasSettlement() { kirimSaatKurang++; throw new Error("HTTP tidak boleh terjadi."); },
    };
    await tolak(
      () => kirimReleaseTercatat(targetT2.id, ADM, driverSaatKurang),
      /belum semua invoice/i, "release seluruh: kirim per intent ditolak bila satu tambahan belum disiapkan",
    );
    ok(kirimSaatKurang === 0, "release seluruh: provider tidak dipanggil saat satu tambahan hilang");
    const pulihT4 = await siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", ADM);
    ok(pulihT4.dibuat === 1 && pulihT4.releases.length === 4,
      "release seluruh: persiapan ulang memulihkan tepat satu tambahan yang hilang");

    // Satu invoice timeout → tetap tidak pasti; persiapan ulang tidak me-reset atau menggandakannya.
    let panggilanTimeout4 = 0;
    const driverTimeout4 = {
      nama: "doku" as const,
      async buatCheckout() { throw new Error("Tidak dipakai dalam uji release."); },
      async cekStatus() { return { status: "PENDING" as const, amount: null, channel: null }; },
      async lepasSettlement() { panggilanTimeout4++; throw new Error("timeout uji seluruh"); },
    };
    await tolak(
      () => kirimReleaseTercatat(targetT2.id, ADM, driverTimeout4),
      /berstatus tidak pasti/i, "release seluruh: timeout satu invoice tidak diklaim berhasil",
    );
    const sesudahTidakPasti = await siapkanReleasePesanan(order4.id, "SBA-UJI-KONGSI", ADM);
    const t2Sesudah = sesudahTidakPasti.releases.find((r) => r.invoice === tambah4a.invoice)!;
    ok(t2Sesudah.status === "tidak_pasti" && t2Sesudah.request_id === targetT2.request_id &&
      panggilanTimeout4 === 1,
      "release seluruh: status tidak pasti dipertahankan dan tidak di-retry otomatis");
    ok((await jdb.jastipSettlementRelease.count({ where: { intent: { order_id: order4.id } } })) === 4,
      "release seluruh: status tidak pasti tidak membuat baris release baru");

    // ---------- release seluruh: invoice aktif yang belum lunas memblokir semuanya ----------
    const { order: order5 } = await buatOrder(`${pre}o5`);
    const pokok5 = await buatTagihanJastip({ orderId: order5.id, jenis: "pokok", pemesanUserId: P1 });
    await prosesNotifikasiJastip({
      invoice: pokok5.invoice, amount: pokok5.bruto, status: "SUCCESS", externalId: `${pre}evt-5-pokok`,
    });
    await jdb.jastipPaymentIntent.update({
      where: { id: pokok5.intentId }, data: { provider_request_id: `${pre}checkout-5-pokok` },
    });
    await J.ajukanHarga(order5.id, J1, { harga_barang: 103_000, jasa_jastiper: 10_000 }, "Kenaikan belum dibayar", `${pre}harga-5`);
    await J.setujuiHarga(order5.id, P1, `${pre}setuju-5`);
    const tambah5 = await buatTagihanJastip({ orderId: order5.id, jenis: "tambahan", pemesanUserId: P1 });
    ok((await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: tambah5.intentId } })).status === "menunggu",
      "release seluruh: invoice tambahan dibuat tetapi belum lunas");

    // Paksa keadaan "selesai & antri" untuk membuktikan guard invoice aktif, bukan alur normal.
    await jdb.jastipOrder.update({
      where: { id: order5.id }, data: { status: J.STATUS.selesai, selesai_at: new Date(), payout_status: "antri" },
    });
    await jdb.jastipPayout.create({ data: {
      order_id: order5.id, jastiper_id: order5.jastiper_id, nominal: 100, biaya_transfer: 2_500,
      rekening_bank: "BCA", rekening_nomor: "789", rekening_atas_nama: "Uji", status: "antri",
      idempotency_key: `${pre}payout-5`,
    } });
    await tolak(
      () => siapkanReleasePesanan(order5.id, "SBA-UJI-KONGSI", ADM),
      /belum lunas/i, "release seluruh: invoice tambahan yang masih menunggu menolak seluruh persiapan",
    );
    ok((await jdb.jastipSettlementRelease.count({ where: { intent: { order_id: order5.id } } })) === 0,
      "release seluruh: invoice pokok tidak dilepas sepihak saat tambahan belum lunas");
  } finally {
    await bersih();
  }

  console.log(gagal ? `\n${gagal} uji gagal.` : "\nSemua uji tagihan DB lulus.");
  if (gagal) process.exit(1);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
