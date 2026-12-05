import "server-only";
import { STATUS, angka, modeSandbox, validIdem } from "./aturan";
import { jdb, kabarJastip, type JastipDb, type JastipPayoutRow } from "./db";
import {
  cairkanDana, potongBiayaLayanan, potongBiayaTransfer, saldoDanaJastip,
} from "./dana";
import { hitungPencairan } from "./pencairan-murni";
import { bolehKelolaPencairan } from "./akses";

// Pencairan: tepat SATU payout per order_id (unique DB), setelah selesai & tanpa sengketa aktif.
//
// Keputusan Tara 5 Des 2026:
// - Hak mitra = harga barang + jasa Jastiper + ongkir (bukan seluruh dana ditahan).
// - Biaya Layanan (+PPN, D1/D4) = hak Kongsi; tidak ikut ditransfer ke mitra.
// - Biaya transfer pencairan (D5, Rp2.500) ditanggung mitra dan dicatat sebagai biaya.
//
// Saat admin menandai transfer selesai, hold dilepas PENUH dan akuntabel:
//   dicairkan (nominal mitra) + biaya_transfer + biaya_layanan = dana_ditahan.
// Hanya nominal mitra yang dicatat sebagai "dicairkan"; biaya Kongsi dan biaya bank
// tidak diklaim sebagai uang yang diterima mitra.

async function rincianOrder(tx: JastipDb, orderId: string) {
  const o = await tx.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
  const offer = await tx.jastipOffer.findUniqueOrThrow({ where: { id: o.offer_id } });
  return { o, offer };
}

export async function ajukanPencairan(a: {
  order_id: string;
  jastiperUserId: string;
  bank: string;
  nomor: string;
  atas_nama: string;
  idem: string;
}): Promise<JastipPayoutRow> {
  const idem = validIdem(a.idem);
  if (!a.bank || !a.nomor || !a.atas_nama) throw new Error("Rekening Jastiper wajib lengkap.");

  // Idempotensi TIDAK boleh menjadi jalan pintas otorisasi: payout lama memuat data
  // rekening mitra. Periksa kepemilikan pesanan SEBELUM mengembalikan baris lama.
  const lama = await jdb.jastipPayout.findUnique({ where: { order_id: a.order_id } });
  if (lama) {
    const profilLama = await jdb.jastiperProfile.findUnique({ where: { user_id: a.jastiperUserId } });
    if (!bolehKelolaPencairan({
      jastiperProfileId: profilLama?.id ?? null,
      payoutJastiperProfileId: lama.jastiper_id,
    })) {
      throw new Error("Hanya Jastiper pemilik pesanan yang bisa mencairkan.");
    }
    const orderLama = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: a.order_id } });
    if (orderLama.payout_status === "ditahan" || orderLama.status === STATUS.sengketa) {
      throw new Error("Pencairan dibekukan oleh sengketa.");
    }
    if (lama.status === "batal") throw new Error("Payout dibatalkan oleh putusan sengketa.");
    return lama;
  }

  return jdb.$transaction(async (tx: JastipDb) => {
    const { o, offer } = await rincianOrder(tx, a.order_id);
    const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { user_id: a.jastiperUserId } });
    if (o.jastiper_id !== profil.id) throw new Error("Hanya Jastiper pemilik pesanan yang bisa mencairkan.");
    if (o.status !== STATUS.selesai) throw new Error("Pesanan belum selesai.");
    if (o.payout_status === "ditahan") throw new Error("Pencairan dibekukan oleh sengketa.");
    if (o.payout_status === "dicairkan" || o.payout_status === "batal") throw new Error("Pencairan sudah diproses.");
    const sengketa = await tx.jastipDispute.findFirst({ where: { order_id: o.id, status: "terbuka" } });
    if (sengketa) throw new Error("Ada sengketa terbuka; dana tidak bisa dicairkan.");

    // Dihitung dari snapshot penawaran + hold, bukan dari input klien. Guard di dalam
    // memastikan hak mitra cukup menutup biaya transfer dan hold tertutup penuh.
    const r = hitungPencairan({
      harga_barang: offer.harga_barang,
      jasa_jastiper: offer.jasa_jastiper,
      ongkir: offer.ongkir,
      biaya_layanan: offer.biaya_layanan,
      biaya_pembayaran: offer.biaya_pembayaran,
      dana_ditahan: o.dana_ditahan,
      biaya_transfer: angka("D5"),
    });

    // Klaim antrean pada baris pesanan sebelum membuat payout. Pembukaan
    // sengketa memakai baris yang sama, sehingga tidak dapat dibekukan lalu
    // tertimpa lagi menjadi `antri` oleh pengajuan yang terlambat.
    const klaim = await tx.jastipOrder.updateMany({
      where: { id: o.id, status: STATUS.selesai, payout_status: "belum" },
      data: { payout_status: "antri", updated_at: new Date() },
    });
    if (klaim.count !== 1) throw new Error("Pencairan berubah atau dibekukan oleh sengketa.");

    const p = await tx.jastipPayout.create({
      data: {
        order_id: o.id,
        jastiper_id: profil.id,
        nominal: r.nominal_mitra,
        biaya_transfer: r.biaya_transfer,
        rekening_bank: a.bank,
        rekening_nomor: a.nomor,
        rekening_atas_nama: a.atas_nama,
        status: "antri",
        idempotency_key: idem,
      },
    });
    await kabarJastip(tx, profil.user_id, {
      kind: "sistem", title: "Pencairan Dana Jastip diajukan",
      body: `Nominal transfer Rp${r.nominal_mitra.toLocaleString("id-ID")} setelah biaya transfer ` +
        `Rp${r.biaya_transfer.toLocaleString("id-ID")}. Menunggu Transfer Keluar pengurus.`,
      href: `/jastiper/${o.id}`,
    });
    return p;
  });
}

/**
 * Admin menandai transfer keluar selesai (sandbox/pengurus). Ledger hold ditutup penuh,
 * atomik & idempoten. Tidak mengklaim Biaya Layanan/biaya transfer sebagai uang mitra.
 */
export async function tandaiCair(payoutId: string, adminUserId: string, referensi: string, idemRaw: unknown) {
  const idem = validIdem(idemRaw);
  if (!modeSandbox()) throw new Error("Pencairan bank nyata belum terverifikasi; pencatatan manual dinonaktifkan.");
  return jdb.$transaction(async (tx: JastipDb) => {
    const p = await tx.jastipPayout.findUniqueOrThrow({ where: { id: payoutId } });
    const profilPenerima = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: p.jastiper_id } });
    if (profilPenerima.user_id === adminUserId) {
      throw new Error("Pengurus tidak boleh menandai pencairan miliknya sendiri sebagai dibayar.");
    }
    if (p.status === "dibayar") return p;
    if (p.status === "batal") throw new Error("Payout sudah dibatalkan.");

    // Catatan keamanan: fungsi ini HANYA mencatat referensi yang diketik pengurus.
    // Ia tidak memverifikasi mutasi bank / bukti transfer, jadi jangan dipakai untuk
    // mengklaim pencairan nyata sebelum integrasi rekonsiliasi bank tersedia.
    const ref = String(referensi ?? "").trim();
    if (!ref) throw new Error("Referensi transfer bank wajib diisi.");
    if (ref.length > 120) throw new Error("Referensi transfer bank terlalu panjang (maks 120 karakter).");

    const { o, offer } = await rincianOrder(tx, p.order_id);
    if (o.status !== STATUS.selesai || o.payout_status !== "antri") throw new Error("Pencairan masih diblokir.");
    const sengketa = await tx.jastipDispute.findFirst({ where: { order_id: o.id, status: "terbuka" } });
    if (sengketa) throw new Error("Sengketa terbuka membekukan pencairan.");

    const r = hitungPencairan({
      harga_barang: offer.harga_barang,
      jasa_jastiper: offer.jasa_jastiper,
      ongkir: offer.ongkir,
      biaya_layanan: offer.biaya_layanan,
      biaya_pembayaran: offer.biaya_pembayaran,
      dana_ditahan: o.dana_ditahan,
      biaya_transfer: p.biaya_transfer,
    });
    if (p.nominal !== r.nominal_mitra) {
      throw new Error(
        `Nominal payout Rp${p.nominal.toLocaleString("id-ID")} tidak sesuai aturan D1/D5 ` +
          `(seharusnya Rp${r.nominal_mitra.toLocaleString("id-ID")}). Batalkan payout lama dan ajukan ulang.`,
      );
    }

    // Kunci baris pesanan sebelum menandai payout dan menulis ledger. Pembukaan
    // sengketa memakai UPDATE pada baris yang sama; hanya satu jalur dapat menang.
    const klaimOrder = await tx.jastipOrder.updateMany({
      where: { id: o.id, status: STATUS.selesai, payout_status: "antri" },
      data: { updated_at: new Date() },
    });
    if (klaimOrder.count !== 1) throw new Error("Pencairan berubah atau dibekukan oleh sengketa.");

    const r2 = await tx.jastipPayout.updateMany({
      where: { id: p.id, status: "antri" },
      data: { status: "dibayar", dibayar_at: new Date(), referensi: ref, dibayar_oleh: adminUserId },
    });
    if (r2.count !== 1) throw new Error("Pencairan berubah saat diproses.");

    // Tiga pelepasan hold dengan kunci idempotensi berbeda; totalnya harus = dana_ditahan.
    await cairkanDana(tx, o.id, r.nominal_mitra, `${idem}:mitra`);
    await potongBiayaTransfer(tx, o.id, r.biaya_transfer, `${idem}:transfer`);
    await potongBiayaLayanan(tx, o.id, r.biaya_layanan, `${idem}:layanan`);

    const sisa = await saldoDanaJastip(tx, o.id);
    if (sisa !== 0) {
      throw new Error(
        `Ledger Dana Jastip tidak tertutup setelah pencairan (sisa Rp${sisa.toLocaleString("id-ID")}). ` +
          "Pencairan dibatalkan; periksa ledger.",
      );
    }

    await tx.jastipOrder.updateMany({ where: { id: o.id }, data: { payout_status: "dicairkan", updated_at: new Date() } });
    await kabarJastip(tx, profilPenerima.user_id, {
      kind: "sistem", title: "Dana Jastip dicairkan",
      body: `Transfer Rp${r.nominal_mitra.toLocaleString("id-ID")} (setelah biaya transfer ` +
        `Rp${r.biaya_transfer.toLocaleString("id-ID")}). Referensi transfer: ${ref}.`,
      href: `/jastiper/${o.id}`,
    });
    await kabarJastip(tx, o.pemesan_id, {
      kind: "sistem", title: "Pesanan Jastip ditutup",
      body: "Dana Jastiper sudah dicairkan.", href: `/jastiper/${o.id}`,
    });
    return await tx.jastipPayout.findUniqueOrThrow({ where: { id: p.id } });
  });
}
