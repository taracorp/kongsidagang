// npx tsx --conditions=react-server scripts/uji/jastiper/refund-request.ts
// Hanya DB development. Tidak menghubungi DOKU atau melakukan refund sungguhan.
import { config } from "dotenv";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  const P = "uji-refund-pemesan";
  const M = "uji-refund-mitra";
  let orderId: string | undefined;
  let offerId: string | undefined;
  let orderKeduaId: string | undefined;
  let offerKeduaId: string | undefined;
  let orderKetigaId: string | undefined;
  let offerKetigaId: string | undefined;
  let orderKeempatId: string | undefined;
  let offerKeempatId: string | undefined;
  // Bersihkan sisa run yang terputus sebelum membuat fixture baru.
  const sisa = await jdb.jastipOrder.findMany({ where: { pemesan_id: P } });
  for (const o of sisa) {
    await jdb.jastipRefundRequest.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipFundTransaction.deleteMany({ where: { order_id: o.id } });
    await jdb.jastipOrder.deleteMany({ where: { id: o.id } });
  }
  await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: M } });
  await jdb.jastiperProfile.deleteMany({ where: { user_id: M } });
  await jdb.user.deleteMany({ where: { id: { in: [P, M] } } });
  try {
    for (const id of [P, M]) {
      await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
    }
    await jdb.jastiperProfile.create({ data: { user_id: M, status: "aktif" } });
    const offer = await J.buatOpenJastip(M, {
      judul: "Uji refund nyata", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000),
      tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    });
    offerId = offer.id;
    const { order } = await J.terimaPenawaran(P, offer.id, "uji-refund-order");
    orderId = order.id;
    await jdb.jastipPaymentIntent.create({ data: {
      order_id: order.id, invoice: order.invoice, jenis: "pokok", offer_version: 1,
      metode: "QRIS", neto_dana: offer.total, biaya_doku: 0, bruto: offer.total,
      status: "menunggu", expires_at: new Date(Date.now() + 3_600_000),
    } });
    process.env.JASTIPER_MODE_SANDBOX = "false";
    let ditolak = false;
    try { await J.ajukanBatalPemesan(order.id, P, "uji-refund-intent-aktif"); }
    catch (e) { ditolak = e instanceof Error && e.message.includes("status pembayaran harus diverifikasi"); }
    if (!ditolak) throw new Error("Intent DOKU aktif tidak boleh dibatalkan langsung.");
    await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: order.id } });
    process.env.JASTIPER_MODE_SANDBOX = "true";
    await J.terimaDana(jdb, order.id, offer.total, "uji-refund-paid");
    await jdb.jastipOrder.updateMany({ where: { id: order.id }, data: { status: "menunggu_pembelian" } });

    // Simulasi hanya cabang logika produksi. Tidak membuat transaksi eksternal.
    process.env.JASTIPER_MODE_SANDBOX = "false";
    await jdb.jastipPaymentIntent.create({ data: {
      order_id: order.id, invoice: `${order.invoice}-T2`, jenis: "tambahan", offer_version: 2,
      metode: "QRIS", neto_dana: 1_000, biaya_doku: 0, bruto: 1_000,
      status: "menunggu", expires_at: new Date(Date.now() + 3_600_000),
    } });
    let tambahanDitolak = false;
    try { await J.ajukanBatalPemesan(order.id, P, "uji-refund-tambahan-aktif"); }
    catch (e) { tambahanDitolak = e instanceof Error && e.message.includes("Tagihan DOKU masih aktif"); }
    if (!tambahanDitolak) throw new Error("Tagihan tambahan aktif harus menahan permintaan refund.");
    await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: order.id } });
    const hasil = await J.ajukanBatalPemesan(order.id, P, "uji-refund-request");
    if (hasil !== "diajukan") throw new Error("Pembatalan berbayar harus menjadi permintaan.");
    const ulang = await J.ajukanBatalPemesan(order.id, P, "uji-refund-request-ulang");
    if (ulang !== "diajukan") throw new Error("Permintaan ulang harus idempoten.");
    const [r, o, ledger] = await Promise.all([
      jdb.jastipRefundRequest.findUnique({ where: { order_id: order.id } }),
      jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } }),
      jdb.jastipFundTransaction.findMany({ where: { order_id: order.id } }),
    ]);
    if (!r || r.nominal_dana !== offer.total || r.status !== "menunggu_provider") {
      throw new Error("Snapshot refund tidak sesuai.");
    }
    let intentSetelahRefundDitolak = false;
    try {
      await jdb.jastipPaymentIntent.create({ data: {
        order_id: order.id, invoice: `${order.invoice}-T2`, jenis: "tambahan", offer_version: 2,
        metode: "QRIS", neto_dana: 1_000, biaya_doku: 0, bruto: 1_000,
        status: "menyiapkan", expires_at: new Date(Date.now() + 3_600_000),
      } });
    } catch (e) {
      intentSetelahRefundDitolak = e instanceof Error && e.message.includes("tagihan baru ditolak");
    }
    if (!intentSetelahRefundDitolak) throw new Error("DB harus menolak intent setelah refund tercatat.");
    if (o.status !== "menunggu_pembelian" || o.payout_status !== "ditahan" || o.dana_ditahan !== offer.total) {
      throw new Error("Pesanan harus tetap berbayar dan pencairan dibekukan.");
    }
    if (ledger.some((l) => l.kind === "dikembalikan")) throw new Error("Ledger mengaku dana sudah kembali.");
    try {
      await J.mulaiPembelian(order.id, M, "uji-refund-beli");
      throw new Error("Pembelian seharusnya diblokir.");
    } catch (e) {
      if (e instanceof Error && e.message === "Pembelian seharusnya diblokir.") throw e;
    }
    try {
      await J.ajukanBatalPemesan(order.id, M, "uji-refund-asing");
      throw new Error("Akun lain seharusnya ditolak.");
    } catch (e) {
      if (e instanceof Error && e.message === "Akun lain seharusnya ditolak.") throw e;
    }

    process.env.JASTIPER_MODE_SANDBOX = "true";
    const offerKedua = await J.buatOpenJastip(M, {
      judul: "Uji balapan refund-intent", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000),
      tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 20_000, jasa_jastiper: 5_000 },
    });
    offerKeduaId = offerKedua.id;
    const { order: orderKedua } = await J.terimaPenawaran(P, offerKedua.id, "uji-refund-order-kedua");
    orderKeduaId = orderKedua.id;
    await J.terimaDana(jdb, orderKedua.id, offerKedua.total, "uji-refund-paid-kedua");
    await jdb.jastipOrder.updateMany({ where: { id: orderKedua.id }, data: { status: "menunggu_pembelian" } });
    process.env.JASTIPER_MODE_SANDBOX = "false";
    const balapan = await Promise.allSettled([
      J.ajukanBatalPemesan(orderKedua.id, P, "uji-refund-race"),
      jdb.jastipPaymentIntent.create({ data: {
        order_id: orderKedua.id, invoice: `${orderKedua.invoice}-T2`, jenis: "tambahan", offer_version: 2,
        metode: "QRIS", neto_dana: 1_000, biaya_doku: 0, bruto: 1_000,
        status: "menyiapkan", expires_at: new Date(Date.now() + 3_600_000),
      } }),
    ]);
    if (balapan.filter((x) => x.status === "fulfilled").length !== 1) {
      throw new Error("Balapan refund-intent harus menghasilkan tepat satu pemenang.");
    }
    const [refundKedua, intentKedua] = await Promise.all([
      jdb.jastipRefundRequest.findUnique({ where: { order_id: orderKedua.id } }),
      jdb.jastipPaymentIntent.findFirst({ where: { order_id: orderKedua.id } }),
    ]);
    if (!!refundKedua === !!intentKedua) throw new Error("Refund dan intent tidak boleh hidup bersamaan.");

    process.env.JASTIPER_MODE_SANDBOX = "true";
    const offerKetiga = await J.buatOpenJastip(M, {
      judul: "Uji balapan batal-checkout", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000),
      tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 15_000, jasa_jastiper: 5_000 },
    });
    offerKetigaId = offerKetiga.id;
    const { order: orderKetiga } = await J.terimaPenawaran(P, offerKetiga.id, "uji-refund-order-ketiga");
    orderKetigaId = orderKetiga.id;
    process.env.JASTIPER_MODE_SANDBOX = "false";
    const balapanCheckout = await Promise.allSettled([
      J.ajukanBatalPemesan(orderKetiga.id, P, "uji-batal-checkout-race"),
      jdb.jastipPaymentIntent.create({ data: {
        order_id: orderKetiga.id, invoice: orderKetiga.invoice, jenis: "pokok", offer_version: 1,
        metode: "QRIS", neto_dana: offerKetiga.total, biaya_doku: 0, bruto: offerKetiga.total,
        status: "menyiapkan", expires_at: new Date(Date.now() + 3_600_000),
        provider_request_id: "uji-refund-race-provider",
      } }),
    ]);
    if (balapanCheckout.filter((x) => x.status === "fulfilled").length !== 1) {
      throw new Error("Balapan batal-checkout nyata harus menghasilkan tepat satu pemenang.");
    }
    const [orderKetigaKini, intentKetiga] = await Promise.all([
      jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderKetiga.id } }),
      jdb.jastipPaymentIntent.findFirst({ where: { order_id: orderKetiga.id } }),
    ]);
    if ((orderKetigaKini.status === "batal_refund") === !!intentKetiga) {
      throw new Error("Status batal dan Checkout DOKU nyata tidak boleh hidup bersamaan.");
    }

    process.env.JASTIPER_MODE_SANDBOX = "true";
    const offerKeempat = await J.buatOpenJastip(M, {
      judul: "Uji balapan refund-beli", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000),
      tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 30_000, jasa_jastiper: 5_000 },
    });
    offerKeempatId = offerKeempat.id;
    const { order: orderKeempat } = await J.terimaPenawaran(P, offerKeempat.id, "uji-refund-order-keempat");
    orderKeempatId = orderKeempat.id;
    await J.terimaDana(jdb, orderKeempat.id, offerKeempat.total, "uji-refund-paid-keempat");
    await jdb.jastipOrder.updateMany({ where: { id: orderKeempat.id }, data: { status: "menunggu_pembelian" } });
    // E2 masih TBD di produk. Isi hanya di proses uji agar cabang mulai beli dapat dijalankan.
    (J.ATURAN as Record<string, number | string>).E2 = 2;
    process.env.JASTIPER_MODE_SANDBOX = "false";
    const balapanBeli = await Promise.allSettled([
      J.ajukanBatalPemesan(orderKeempat.id, P, "uji-refund-beli-race"),
      J.mulaiPembelian(orderKeempat.id, M, "uji-beli-refund-race"),
    ]);
    if (balapanBeli.filter((x) => x.status === "fulfilled").length !== 1) {
      throw new Error("Balapan refund versus mulai beli harus menghasilkan tepat satu pemenang.");
    }
    const [akhirKeempat, refundKeempat] = await Promise.all([
      jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderKeempat.id } }),
      jdb.jastipRefundRequest.findUnique({ where: { order_id: orderKeempat.id } }),
    ]);
    if (akhirKeempat.status === "sedang_membeli") {
      if (refundKeempat || akhirKeempat.payout_status === "ditahan") throw new Error("Pembelian menang tetapi refund ikut tercatat.");
    } else if (akhirKeempat.status === "menunggu_pembelian") {
      if (!refundKeempat || akhirKeempat.payout_status !== "ditahan") throw new Error("Refund menang tetapi pencairan tidak dibekukan.");
    } else throw new Error("Status akhir balapan refund-beli tidak dikenal.");
    console.log("PASS: refund idempoten, hold aman, serta tiga balapan uang dan pembelian punya satu pemenang");
  } finally {
    process.env.JASTIPER_MODE_SANDBOX = "true";
    const { ATURAN, TBD } = await import("@/lib/domain/jastiper/aturan");
    (ATURAN as Record<string, number | string>).E2 = TBD;
    if (orderId) {
      await jdb.jastipRefundRequest.deleteMany({ where: { order_id: orderId } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: orderId } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: orderId } });
      await jdb.jastipOrder.deleteMany({ where: { id: orderId } });
    }
    if (orderKeduaId) {
      await jdb.jastipRefundRequest.deleteMany({ where: { order_id: orderKeduaId } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: orderKeduaId } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: orderKeduaId } });
      await jdb.jastipOrder.deleteMany({ where: { id: orderKeduaId } });
    }
    if (orderKetigaId) {
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: orderKetigaId } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: orderKetigaId } });
      await jdb.jastipOrder.deleteMany({ where: { id: orderKetigaId } });
    }
    if (orderKeempatId) {
      await jdb.jastipRefundRequest.deleteMany({ where: { order_id: orderKeempatId } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: orderKeempatId } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: orderKeempatId } });
      await jdb.jastipOrder.deleteMany({ where: { id: orderKeempatId } });
    }
    if (offerId) await jdb.jastipOffer.deleteMany({ where: { id: offerId } });
    if (offerKeduaId) await jdb.jastipOffer.deleteMany({ where: { id: offerKeduaId } });
    if (offerKetigaId) await jdb.jastipOffer.deleteMany({ where: { id: offerKetigaId } });
    if (offerKeempatId) await jdb.jastipOffer.deleteMany({ where: { id: offerKeempatId } });
    await jdb.jastiperProfile.deleteMany({ where: { user_id: M } });
    await jdb.user.deleteMany({ where: { id: { in: [P, M] } } });
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
