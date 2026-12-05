// Uji DB + mock JastipPaymentIntent:
//   npx tsx --conditions=react-server scripts/uji/jastiper/payment-intent.ts
//
// Membuktikan:
//   - invoice intent unik per (pesanan, jenis, offer_version): pokok, tambahan -T2, -T3
//   - metode wajib aktif QRIS/VA; bruto = neto Dana Jastip + biaya DOKU (rincianIntent)
//   - nominal & metode dibekukan di DB (trigger migrasi 20261205000000)
//   - checkout berulang idempoten: satu intent, invoice sama
//   - notifikasi cocok invoice + bruto + status intent; hanya neto masuk ledger & ditahan
//   - FAILED/EXPIRED tidak mengkredit; replay aman
//   - gate G5 nyata tetap tertutup
//
// TIDAK memanggil DOKU asli dan TIDAK memakai uang nyata (driver tiruan DOKU_MOCK).
// Hanya memakai data uji berprefix "uji-intent-" dan membersihkannya di akhir.

import { config } from "dotenv";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";
process.env.DOKU_MOCK = "true";
process.env.NEXT_PUBLIC_DOKU_METODE = "QRIS,VIRTUAL_ACCOUNT_BCA";
delete process.env.JASTIPER_GATE_DITANDATANGANI;

const P1 = "uji-intent-p1";
const J1 = "uji-intent-j1";
const pre = "uji-intent-";

let gagal = 0;
const ok = (c: boolean, m: string) => {
  console.log(c ? "✓" : "✗", m);
  if (!c) gagal++;
};
const tolak = async (fn: () => Promise<unknown>, pola: RegExp, m: string) => {
  let pesan = "";
  try {
    await fn();
  } catch (e) {
    pesan = e instanceof Error ? e.message : String(e);
  }
  ok(pola.test(pesan), `${m} → "${pesan.slice(0, 100)}"`);
};

async function main() {
  // Impor DB/domain HARUS dinamis: modul membaca env saat dievaluasi.
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  const T = await import("@/lib/domain/jastiper/tagihan");
  const I = await import("@/lib/domain/jastiper/payment-intent");

  async function bersih() {
    const orders = await jdb.jastipOrder.findMany({ where: { pemesan_id: P1 } });
    for (const o of orders) {
      await jdb.jastipProofAccess.deleteMany({ where: { proof: { order_id: o.id } } });
      await jdb.jastipProof.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipDispute.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipHandover.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentEvent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPayout.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipOrder.deleteMany({ where: { id: o.id } });
    }
    await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: J1 } });
    await jdb.jastiperProfile.deleteMany({ where: { user_id: J1 } });
    await jdb.user.deleteMany({ where: { id: { in: [P1, J1] } } });
  }

  await bersih();
  for (const id of [P1, J1]) await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
  await jdb.jastiperProfile.create({ data: { user_id: J1, status: "aktif" } });

  const orderBaru = async (idem: string) => {
    const offer = await J.buatOpenJastip(J1, {
      judul: "Barang uji PaymentIntent", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    });
    const { order } = await J.terimaPenawaran(P1, offer.id, idem);
    return { offer, order };
  };

  try {
    const { offer, order } = await orderBaru(`${pre}o1`);
    const netoPokok = offer.total;
    const rincianQris = I.rincianIntent({ neto: netoPokok, metode: "QRIS" });

    // ---------- checkout: intent beku + bruto = neto + biaya DOKU ----------
    const t1 = await T.buatTagihanJastip({
      orderId: order.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS",
    });
    ok(t1.invoice === order.invoice, "invoice intent pokok = invoice pesanan");
    ok(t1.neto === netoPokok, "neto intent = total snapshot penawaran (bukan input klien)");
    ok(t1.biayaDoku === rincianQris.biaya_doku, "biaya DOKU intent = rincianIntent");
    ok(t1.bruto === netoPokok + rincianQris.biaya_doku, "bruto intent = neto + biaya DOKU");
    ok(t1.metode === "QRIS", "metode intent tersimpan QRIS");

    const i1 = await jdb.jastipPaymentIntent.findUnique({ where: { invoice: t1.invoice } });
    ok(!!i1, "intent tersimpan di DB");
    ok(
      i1?.order_id === order.id && i1.jenis === "pokok" && i1.offer_version === order.offer_version &&
        i1.neto_dana === netoPokok && i1.biaya_doku === rincianQris.biaya_doku &&
        i1.bruto === rincianQris.bruto && i1.metode === "QRIS" && i1.status === "menunggu",
      "baris intent membekukan invoice, jenis, versi, neto, biaya, bruto, metode, status",
    );

    // ---------- checkout berulang idempoten ----------
    const t1ulang = await T.buatTagihanJastip({
      orderId: order.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS",
    });
    ok(t1ulang.invoice === t1.invoice && t1ulang.bruto === t1.bruto && t1ulang.url === t1.url,
      "checkout ulang memakai intent dan URL yang sama");
    const [t1a, t1b] = await Promise.all([
      T.buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" }),
      T.buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" }),
    ]);
    ok(t1a.invoice === t1b.invoice && t1a.invoice === t1.invoice, "checkout bersamaan tetap satu invoice");
    const jumlahPokok = await jdb.jastipPaymentIntent.count({
      where: { order_id: order.id, jenis: "pokok", offer_version: order.offer_version },
    });
    ok(jumlahPokok === 1, "DB hanya punya satu intent pokok untuk order+versi");

    // ---------- metode wajib aktif QRIS/VA ----------
    await tolak(
      () => T.buatTagihanJastip({ orderId: order.id, jenis: "pokok", pemesanUserId: P1, metode: "VIRTUAL_ACCOUNT_BCA" }),
      /sudah dibekukan/i,
      "metode berbeda pada intent beku ditolak (nominal/metode tidak bisa diganti)",
    );

    const { order: orderMetode } = await orderBaru(`${pre}o-metode`);
    await tolak(
      () => T.buatTagihanJastip({ orderId: orderMetode.id, jenis: "pokok", pemesanUserId: P1, metode: "EMONEY_DANA" }),
      /tidak aktif|QRIS\/VA/i,
      "metode aktif tetapi e-wallet ditolak",
    );
    await tolak(
      () => T.buatTagihanJastip({ orderId: orderMetode.id, jenis: "pokok", pemesanUserId: P1, metode: "TIDAK_ADA" }),
      /tidak aktif|Metode/i,
      "metode tak dikenal ditolak",
    );

    const { order: orderVA } = await orderBaru(`${pre}o-va`);
    const tVA = await T.buatTagihanJastip({
      orderId: orderVA.id, jenis: "pokok", pemesanUserId: P1, metode: "VIRTUAL_ACCOUNT_BCA",
    });
    ok(tVA.metode === "VIRTUAL_ACCOUNT_BCA" && tVA.bruto > tVA.neto, "VA aktif diterima dan biaya DOKU ditanggung pembeli");

    // ---------- nominal/metode dibekukan di DB ----------
    await tolak(
      () => jdb.jastipPaymentIntent.update({ where: { id: i1!.id }, data: { neto_dana: netoPokok + 1 } }),
      /tidak boleh mengubah/i,
      "trigger DB menolak perubahan neto",
    );
    await tolak(
      () => jdb.jastipPaymentIntent.update({ where: { id: i1!.id }, data: { metode: "VIRTUAL_ACCOUNT_BCA" } }),
      /tidak boleh mengubah/i,
      "trigger DB menolak perubahan metode",
    );
    await jdb.jastipPaymentIntent.update({ where: { id: i1!.id }, data: { provider_request_id: `${pre}request-asli` } });
    await tolak(
      () => jdb.jastipPaymentIntent.update({ where: { id: i1!.id }, data: { provider_request_id: `${pre}request-diganti` } }),
      /tidak boleh mengubah/i,
      "trigger DB membekukan Request-Id provider setelah tersimpan",
    );
    const i1beku = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: i1!.id } });
    ok(i1beku.neto_dana === netoPokok && i1beku.metode === "QRIS", "nilai beku tidak berubah setelah percobaan update");

    // ---------- notifikasi: invoice/bruto/status intent harus cocok ----------
    const ledgerAwal = await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } });
    ok(ledgerAwal.length === 0, "belum ada ledger sebelum notifikasi lunas");

    ok(
      (await T.prosesNotifikasiJastip({
        invoice: `${t1.invoice}-X`, amount: t1.bruto, status: "SUCCESS", externalId: `${pre}evt-asing`,
      })) === "tidak_dikenal",
      "invoice di luar intent tidak dikenal",
    );
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: t1.invoice, amount: t1.bruto - 100, status: "SUCCESS", externalId: `${pre}evt-salah`,
        originalRequestId: `${pre}request-asli`,
      })) === "ditolak",
      "bruto tidak cocok ditolak",
    );
    const i1salah = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: i1!.id } });
    ok(i1salah.status === "menunggu", "notifikasi salah tidak mengubah status intent");
    ok(
      (await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } })).length === 0,
      "notifikasi salah tidak mengkredit ledger",
    );

    const lunas = await T.prosesNotifikasiJastip({
      invoice: t1.invoice, amount: t1.bruto, status: "SUCCESS", externalId: `${pre}evt-1`,
      originalRequestId: `${pre}request-asli`,
    });
    ok(lunas === "lunas", "notifikasi dengan invoice + bruto + intent menunggu diterima");
    const oLunas = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(oLunas.status === J.STATUS.menunggu_pembelian, "pesanan lanjut menunggu_pembelian");
    ok(oLunas.dibayar === netoPokok && oLunas.dana_ditahan === netoPokok, "hanya neto yang masuk & ditahan");
    ok(oLunas.dibayar !== t1.bruto, "bruto (termasuk biaya DOKU) tidak dikreditkan");

    const ledger = await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } });
    const masuk = ledger.filter((r) => r.kind === J.JENIS_LEDGER.masuk);
    const ditahan = ledger.filter((r) => r.kind === J.JENIS_LEDGER.ditahan);
    ok(masuk.length === 1 && masuk[0].amount === netoPokok, "ledger masuk = neto");
    ok(ditahan.length === 1 && ditahan[0].amount === netoPokok, "ledger ditahan = neto");
    ok(!ledger.some((r) => r.amount === t1.bruto), "tidak ada baris ledger sebesar bruto");
    const i1lunas = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: i1!.id } });
    ok(i1lunas.status === "lunas", "status intent menjadi lunas");
    const evt1 = await jdb.jastipPaymentEvent.findUniqueOrThrow({ where: { external_id: `${pre}evt-1` } });
    ok(evt1.amount === t1.bruto && evt1.invoice === t1.invoice, "event audit mencatat bruto & invoice intent");

    // ---------- replay aman ----------
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: t1.invoice, amount: t1.bruto, status: "SUCCESS", externalId: `${pre}evt-1`,
        originalRequestId: `${pre}request-asli`,
      })) === "sudah",
      "replay external_id sama diabaikan",
    );
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: t1.invoice, amount: t1.bruto, status: "SUCCESS", externalId: `${pre}evt-1b`,
        originalRequestId: `${pre}request-asli`,
      })) === "sudah",
      "external_id berbeda pada intent lunas tidak mengkredit ulang",
    );
    ok(
      (await jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } })).length === ledger.length,
      "replay tidak menambah ledger",
    );
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: t1.invoice, amount: t1.bruto, status: "FAILED", externalId: `${pre}evt-1-gagal`,
        originalRequestId: `${pre}request-asli`,
      })) === "sudah",
      "FAILED setelah lunas tidak menurunkan status intent",
    );
    const i1akhir = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: i1!.id } });
    ok(i1akhir.status === "lunas", "intent tetap lunas");

    // ---------- FAILED / EXPIRED tidak mengkredit ----------
    const { order: orderF } = await orderBaru(`${pre}o-f`);
    const tF = await T.buatTagihanJastip({ orderId: orderF.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" });
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tF.invoice, amount: tF.bruto, status: "FAILED", externalId: `${pre}evt-f`,
      })) === "gagal",
      "FAILED dicatat gagal",
    );
    const iF = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { invoice: tF.invoice } });
    ok(iF.status === "batal", "FAILED menandai intent batal");
    const oF = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderF.id } });
    ok(oF.status === J.STATUS.menunggu_pembayaran && oF.dibayar === 0, "FAILED tidak mengubah pesanan");
    ok(
      (await jdb.jastipFundTransaction.findMany({ where: { order_id: orderF.id } })).length === 0,
      "FAILED tidak mengkredit ledger",
    );
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tF.invoice, amount: tF.bruto, status: "SUCCESS", externalId: `${pre}evt-f-sukses`,
      })) === "ditolak",
      "SUCCESS setelah FAILED ditolak (status intent bukan menunggu)",
    );
    ok(
      (await jdb.jastipFundTransaction.findMany({ where: { order_id: orderF.id } })).length === 0,
      "SUCCESS setelah FAILED tetap tidak mengkredit",
    );
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tF.invoice, amount: tF.bruto, status: "FAILED", externalId: `${pre}evt-f`,
      })) === "sudah",
      "replay FAILED aman",
    );
    const tF2 = await T.buatTagihanJastip({
      orderId: orderF.id, jenis: "pokok", pemesanUserId: P1, metode: "VIRTUAL_ACCOUNT_BCA",
    });
    ok(tF2.invoice === `${orderF.invoice}-A2` && tF2.invoice !== tF.invoice,
      "retry setelah FAILED mendapat invoice A2 yang berbeda");
    ok(tF2.metode === "VIRTUAL_ACCOUNT_BCA" && tF2.bruto !== tF.bruto,
      "retry boleh memilih metode baru dengan biaya DOKU beku baru");
    ok(T.uraiInvoice(tF2.invoice)?.invoicePokok === orderF.invoice,
      "invoice A2 terurai ke pesanan pokok");
    ok((await T.prosesNotifikasiJastip({
      invoice: tF2.invoice, amount: tF2.bruto, status: "SUCCESS", externalId: `${pre}evt-f-a2`,
    })) === "lunas", "retry A2 dapat lunas");
    const oF2 = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderF.id } });
    ok(oF2.dibayar === tF2.neto && oF2.dana_ditahan === tF2.neto,
      "retry A2 hanya mengkredit neto satu kali");

    const { order: orderE } = await orderBaru(`${pre}o-e`);
    const tE = await T.buatTagihanJastip({ orderId: orderE.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" });
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tE.invoice, amount: tE.bruto, status: "EXPIRED", externalId: `${pre}evt-e`,
      })) === "gagal",
      "EXPIRED dicatat gagal",
    );
    const iE = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { invoice: tE.invoice } });
    ok(iE.status === "kedaluwarsa", "EXPIRED menandai intent kedaluwarsa");
    ok(
      (await jdb.jastipFundTransaction.findMany({ where: { order_id: orderE.id } })).length === 0,
      "EXPIRED tidak mengkredit ledger",
    );

    // ---------- tambahan berulang T2/T3 dapat dibedakan ----------
    const { order: orderT } = await orderBaru(`${pre}o-t`);
    const tPokok = await T.buatTagihanJastip({
      orderId: orderT.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS",
    });
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tPokok.invoice, amount: tPokok.bruto, status: "SUCCESS", externalId: `${pre}evt-t-pokok`,
      })) === "lunas",
      "pokok T2/T3 lunas lebih dulu",
    );

    await J.ajukanHarga(orderT.id, J1, { harga_barang: 116_000, jasa_jastiper: 10_000 }, "harga naik 1", `${pre}naik-1`);
    await J.setujuiHarga(orderT.id, P1, `${pre}setuju-1`);
    const tT2 = await T.buatTagihanJastip({
      orderId: orderT.id, jenis: "tambahan", pemesanUserId: P1, metode: "QRIS",
    });
    ok(tT2.invoice === `${orderT.invoice}-T2`, "tambahan pertama memakai invoice -T2");
    ok(tT2.neto === 16_000, "neto T2 = total baru − total lama");
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tT2.invoice, amount: tT2.bruto, status: "SUCCESS", externalId: `${pre}evt-t2`,
      })) === "lunas",
      "notifikasi T2 lunas",
    );
    let oT = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderT.id } });
    ok(oT.total_dana === 130_000 && oT.tambahan_dibayar === 16_000, "T2 menambah total_dana & tambahan_dibayar");

    await J.ajukanHarga(orderT.id, J1, { harga_barang: 136_000, jasa_jastiper: 10_000 }, "harga naik 2", `${pre}naik-2`);
    await J.setujuiHarga(orderT.id, P1, `${pre}setuju-2`);
    const tT3 = await T.buatTagihanJastip({
      orderId: orderT.id, jenis: "tambahan", pemesanUserId: P1, metode: "QRIS",
    });
    ok(tT3.invoice === `${orderT.invoice}-T3`, "tambahan kedua memakai invoice -T3");
    ok(tT3.invoice !== tT2.invoice, "invoice T2 dan T3 berbeda");
    ok(tT3.neto === 20_000, "neto T3 = total baru − total sebelumnya");
    ok(
      (await T.prosesNotifikasiJastip({
        invoice: tT3.invoice, amount: tT3.bruto, status: "SUCCESS", externalId: `${pre}evt-t3`,
      })) === "lunas",
      "notifikasi T3 lunas",
    );
    oT = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderT.id } });
    ok(oT.total_dana === 150_000 && oT.tambahan_dibayar === 36_000, "T3 menambah total_dana & tambahan_dibayar");

    const intentsT = await jdb.jastipPaymentIntent.findMany({ where: { order_id: orderT.id } });
    ok(intentsT.length === 3, "tiga intent: pokok, T2, T3");
    const tambahan = await jdb.jastipFundTransaction.findMany({
      where: { order_id: orderT.id, kind: J.JENIS_LEDGER.tambahan },
      orderBy: { amount: "asc" },
    });
    ok(
      tambahan.length === 2 && tambahan[0].amount === 16_000 && tambahan[1].amount === 20_000 &&
        tambahan[0].idempotency_key !== tambahan[1].idempotency_key,
      "ledger tambahan T2/T3 tercatat terpisah",
    );
    const holdT = await jdb.jastipFundTransaction.findMany({
      where: { order_id: orderT.id, kind: J.JENIS_LEDGER.ditahan },
    });
    ok(holdT.length === 3, "hold pokok + T2 + T3 tercatat terpisah");
    ok(
      holdT.reduce((n, r) => n + r.amount, 0) === oT.dana_ditahan,
      "jumlah hold = dana_ditahan pesanan",
    );

    // ---------- gate G5 nyata tetap tertutup ----------
    const lamaMock = process.env.DOKU_MOCK;
    const lamaId = process.env.DOKU_CLIENT_ID;
    const lamaSecret = process.env.DOKU_SECRET_KEY;
    process.env.DOKU_MOCK = "false";
    process.env.DOKU_CLIENT_ID = "uji-client";
    process.env.DOKU_SECRET_KEY = "uji-secret";
    const { gateDitandatangani } = await import("@/lib/domain/jastiper/aturan");
    ok(gateDitandatangani() === false, "gate G5 belum ditandatangani di lingkungan uji");
    const { order: orderGate } = await orderBaru(`${pre}o-gate`);
    await tolak(
      () => T.buatTagihanJastip({ orderId: orderGate.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" }),
      /gate produksi|belum ditandatangani/i,
      "checkout DOKU nyata diblokir gate G5",
    );
    const { order: orderTimeout } = await orderBaru(`${pre}o-timeout`);
    const fetchAsli = globalThis.fetch;
    process.env.JASTIPER_GATE_DITANDATANGANI = "true";
    process.env.JASTIPER_DOKU_HOLD_ACTIVE = "true";
    const nodeEnvAwal = process.env.NODE_ENV;
    Reflect.set(process.env, "NODE_ENV", "production");
    try {
      await tolak(
        () => T.buatTagihanJastip({ orderId: orderTimeout.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" }),
        /refund DOKU dan pencairan bank belum terverifikasi/,
        "gate dan Hold saja tidak boleh membuka Checkout uang nyata",
      );
      const intentProduksi = await jdb.jastipPaymentIntent.findMany({ where: { order_id: orderTimeout.id } });
      ok(intentProduksi.length === 0, "penolakan Checkout produksi tidak membuat intent");
    } finally {
      if (nodeEnvAwal === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
      else Reflect.set(process.env, "NODE_ENV", nodeEnvAwal);
    }
    globalThis.fetch = async () => { throw new Error("timeout jaringan uji"); };
    try {
      await tolak(
        () => T.buatTagihanJastip({ orderId: orderTimeout.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" }),
        /timeout jaringan uji/,
        "timeout DOKU tidak dianggap gagal pasti",
      );
      const tertahan = await jdb.jastipPaymentIntent.findFirst({ where: { order_id: orderTimeout.id } });
      ok(tertahan?.status === "menyiapkan" && Boolean(tertahan.provider_request_id),
        "Request-Id tersimpan sebelum jaringan dan intent tetap menyiapkan");
      await tolak(
        () => T.buatTagihanJastip({ orderId: orderTimeout.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" }),
        /sedang disiapkan/,
        "retry setelah timeout tidak membuat invoice kedua",
      );
      const tertahanSemua = await jdb.jastipPaymentIntent.findMany({ where: { order_id: orderTimeout.id } });
      ok(tertahanSemua.length === 1, "timeout menyisakan satu invoice untuk rekonsiliasi");
      globalThis.fetch = async () => new Response(JSON.stringify({
        transaction: { status: "PENDING" }, order: { amount: tertahan!.bruto },
      }), { status: 200, headers: { "content-type": "application/json" } });
      ok((await T.rekonsiliasiIntentMenyiapkan(tertahan!.id)) === "tertahan",
        "status DOKU PENDING tetap menahan invoice");
      globalThis.fetch = async () => new Response(JSON.stringify({
        transaction: { status: "SUCCESS", original_request_id: "request-asal-salah" },
        order: { invoice_number: tertahan!.invoice, amount: tertahan!.bruto }, channel: { id: "QRIS" },
      }), { status: 200, headers: { "content-type": "application/json" } });
      await tolak(
        () => T.rekonsiliasiIntentMenyiapkan(tertahan!.id),
        /Request-Id asal status DOKU tidak cocok/i,
        "rekonsiliasi SUCCESS dengan Request-Id asal salah ditolak",
      );
      const sesudahAsalSalah = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: tertahan!.id } });
      ok(sesudahAsalSalah.status === "menyiapkan", "status salah tidak mengkredit atau menutup intent");
      globalThis.fetch = async () => new Response(JSON.stringify({
        transaction: { status: "SUCCESS", original_request_id: tertahan!.provider_request_id },
        order: { invoice_number: "JT-INVOICE-LAIN", amount: tertahan!.bruto }, channel: { id: "QRIS" },
      }), { status: 200, headers: { "content-type": "application/json" } });
      await tolak(
        () => T.rekonsiliasiIntentMenyiapkan(tertahan!.id),
        /Identitas invoice/i,
        "rekonsiliasi SUCCESS untuk invoice lain ditolak",
      );
      globalThis.fetch = async () => new Response(JSON.stringify({
        transaction: { status: "FAILED", original_request_id: tertahan!.provider_request_id },
        order: { invoice_number: tertahan!.invoice, amount: 0 }, channel: { id: "QRIS" },
      }), { status: 200, headers: { "content-type": "application/json" } });
      await tolak(
        () => T.rekonsiliasiIntentMenyiapkan(tertahan!.id),
        /Nominal status DOKU tidak cocok/i,
        "rekonsiliasi FAILED nominal nol tidak menutup invoice",
      );
      const sesudahGagalNol = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: tertahan!.id } });
      ok(sesudahGagalNol.status === "menyiapkan", "FAILED nol tidak menutup intent saat rekonsiliasi");
      globalThis.fetch = async () => new Response(JSON.stringify({
        transaction: { status: "SUCCESS", original_request_id: tertahan!.provider_request_id },
        order: { invoice_number: tertahan!.invoice, amount: tertahan!.bruto }, channel: { id: "QRIS" },
      }), { status: 200, headers: { "content-type": "application/json" } });
      ok((await T.rekonsiliasiIntentMenyiapkan(tertahan!.id)) === "lunas",
        "rekonsiliasi SUCCESS sah setelah timeout mengkredit neto sekali");
      ok((await T.rekonsiliasiIntentMenyiapkan(tertahan!.id)) === "sudah",
        "rekonsiliasi berulang idempoten");
    } finally {
      globalThis.fetch = fetchAsli;
      delete process.env.JASTIPER_GATE_DITANDATANGANI;
      delete process.env.JASTIPER_DOKU_HOLD_ACTIVE;
    }
    process.env.DOKU_MOCK = lamaMock;
    if (lamaId === undefined) delete process.env.DOKU_CLIENT_ID; else process.env.DOKU_CLIENT_ID = lamaId;
    if (lamaSecret === undefined) delete process.env.DOKU_SECRET_KEY; else process.env.DOKU_SECRET_KEY = lamaSecret;

    // Bukti bahwa orderGate tidak meninggalkan intent nyata.
    const intentsGate = await jdb.jastipPaymentIntent.findMany({ where: { order_id: orderGate.id } });
    ok(intentsGate.length === 0, "checkout yang diblokir gate tidak membuat intent");
  } finally {
    await bersih();
  }

  console.log(gagal ? `\n${gagal} uji payment intent gagal.` : "\nSemua uji payment intent DB/mock lulus.");
  if (gagal) process.exit(1);
}

main().catch((e) => {
  console.error("✗", e);
  process.exit(1);
});
