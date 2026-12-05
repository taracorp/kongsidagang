import "server-only";
import { randomBytes } from "node:crypto";
import {
  ATURAN, JENIS_LEDGER, STATUS, TBD, modeSandbox, statusBisaRefund, validIdem,
  type StatusOrder,
} from "./aturan";
import { hitungBiaya, ringkasBiaya, selisihHarga, type MasukanBiaya, type RincianBiaya } from "./biaya";
import { jdb, kabarJastip, kabarPengurusJastip, type JastipDb, type JastipOfferRow, type JastipOrderRow } from "./db";
import { kembalikanDana } from "./dana";
import { periksaJastiper, periksaPenawaran, periksaPemesan, tenggatBukti } from "./reputasi";
import { ambilOrder, transisi, transisiDariBanyak } from "./state";

// Open Jastip & Minta Titip: kuota, tenggat, foto, kalkulator biaya.
// Penawaran = snapshot; perubahan apa pun membuat versi baru (AC-04).

export const STATUS_AKTIF: readonly StatusOrder[] = [
  STATUS.menunggu_pembayaran, STATUS.menunggu_pembelian, STATUS.menunggu_persetujuan_harga,
  STATUS.sedang_membeli, STATUS.bukti_terlambat, STATUS.menunggu_serah_terima, STATUS.sengketa,
];

export type InputPenawaran = {
  judul: string;
  kategori?: string | null;
  lokasi?: string | null;
  deskripsi?: string | null;
  foto_url: string;
  foto_kota?: string | null;
  foto_provinsi?: string | null;
  biaya: MasukanBiaya;
  kuota: number;
  tenggat_slot: Date;
  tenggat_event: Date;
};

export function invoiceJastip(): string {
  return `JT-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

/** Checklist minimum tiap penawaran: kuota > 0, tenggat depan, foto ada, total > 0 (AC-03). */
export function validPenawaran(i: InputPenawaran, sekarang = new Date()): RincianBiaya {
  if (!String(i.judul ?? "").trim()) throw new Error("Isi barang/event penawaran.");
  if (!String(i.foto_url ?? "").trim()) throw new Error("Foto penawaran wajib ada.");
  if (!modeSandbox() && !/^\/uploads\/jastiper\/penawaran\/[a-f0-9-]{36}\.jpg$/.test(i.foto_url)) {
    throw new Error("Foto penawaran harus diunggah melalui aplikasi.");
  }
  if (!Number.isSafeInteger(i.kuota) || i.kuota <= 0 || i.kuota > 2_147_483_647) {
    throw new Error("Kuota harus bilangan bulat positif dalam batas sistem.");
  }
  if (!(i.tenggat_slot instanceof Date) || !Number.isFinite(i.tenggat_slot.getTime()) ||
      i.tenggat_slot <= sekarang) throw new Error("Tenggat pengambilan slot harus tanggal sah di masa depan.");
  if (!(i.tenggat_event instanceof Date) || !Number.isFinite(i.tenggat_event.getTime()) ||
      i.tenggat_event <= sekarang) throw new Error("Tenggat event harus tanggal sah di masa depan.");
  if (i.tenggat_event <= i.tenggat_slot) throw new Error("Tenggat event harus setelah penutupan slot.");
  const r = hitungBiaya(i.biaya);
  if (i.biaya.jasa_jastiper != null && ATURAN.D2 !== TBD && r.jasa_jastiper > (ATURAN.D2 as number)) {
    throw new Error("Jasa Jastiper melebihi batas yang ditetapkan.");
  }
  return r;
}

function dataOffer(i: InputPenawaran, r: RincianBiaya, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    judul: String(i.judul).trim().slice(0, 160),
    kategori: i.kategori ?? null,
    lokasi: i.lokasi ?? null,
    deskripsi: i.deskripsi ?? null,
    foto_url: i.foto_url,
    foto_kota: i.foto_kota ?? null,
    foto_provinsi: i.foto_provinsi ?? null,
    harga_barang: r.harga_barang,
    jasa_jastiper: r.jasa_jastiper,
    biaya_layanan: r.biaya_layanan,
    ongkir: r.ongkir,
    biaya_pembayaran: r.biaya_pembayaran,
    total: r.total,
    kuota: i.kuota,
    tenggat_slot: i.tenggat_slot,
    tenggat_event: i.tenggat_event,
    ...extra,
  };
}

/** Open Jastip — Jastiper membuka penawaran. Guest boleh melihat tanpa login. */
export async function buatOpenJastip(userId: string, i: InputPenawaran): Promise<JastipOfferRow> {
  const r = validPenawaran(i);
  const profil = await jdb.jastiperProfile.findUnique({ where: { user_id: userId } });
  const aktif = await jdb.jastipOrder.count({
    where: { jastiper_id: profil?.id ?? "", status: { in: [...STATUS_AKTIF] } },
  });
  const cek = periksaPenawaran(profil, i.kuota, r.total, aktif);
  if (!cek.boleh) throw new Error(cek.alasan ?? "Jastiper belum boleh membuka penawaran.");
  return jdb.jastipOffer.create({
    data: dataOffer(i, r, {
      jenis: "open_jastip", jastiper_id: profil!.id, pemesan_id: null,
      status: modeSandbox() ? "terbit" : "menunggu_tinjauan", version: 1, offer_root_id: null, dibuat_oleh: userId,
      catatan_sandbox: cek.catatan.join(" | ") || null,
    }),
  });
}

/** Draft Minta Titip — tamu boleh menyimpan tanpa akun; login hanya saat komitmen/bayar (AC-02). */
export async function simpanDraftMintaTitip(
  i: InputPenawaran, guestKey: string, pemesanUserId: string | null = null,
): Promise<JastipOfferRow> {
  const r = validPenawaran(i);
  const kunci = pemesanUserId ? null : validIdem(guestKey);
  return jdb.jastipOffer.create({
    data: dataOffer(i, r, {
      jenis: "request_jastip", jastiper_id: null, pemesan_id: pemesanUserId,
      guest_key: kunci, status: modeSandbox() ? "draf" : "menunggu_tinjauan", version: 1, offer_root_id: null,
      dibuat_oleh: pemesanUserId,
    }),
  });
}

/** Jastiper menjawab Minta Titip dengan SATU penawaran sederhana (tanpa tawar-menawar). */
export async function kirimPenawaran(userId: string, requestId: string, i: InputPenawaran): Promise<JastipOfferRow> {
  const r = validPenawaran(i);
  const req = await jdb.jastipOffer.findUnique({ where: { id: requestId } });
  if (!req || req.jenis !== "request_jastip" || req.status !== "draf" || !req.moderasi_at ||
      !req.pemesan_id || req.tenggat_slot <= new Date()) {
    throw new Error("Permintaan tidak tersedia untuk dijawab.");
  }
  const profil = await jdb.jastiperProfile.findUnique({ where: { user_id: userId } });
  const cek = periksaJastiper(profil);
  if (!cek.boleh) throw new Error(cek.alasan ?? "Jastiper belum boleh kirim penawaran.");

  return jdb.$transaction(async (tx) => {
    const tutup = await tx.jastipOffer.updateMany({
      where: { id: requestId, status: "draf", moderasi_at: { not: null } },
      data: { status: "ditutup" },
    });
    if (tutup.count !== 1) throw new Error("Permintaan sudah dijawab.");
    const tawaran = await tx.jastipOffer.create({
      data: dataOffer(i, r, {
        jenis: "request_jastip", jastiper_id: profil!.id, pemesan_id: req.pemesan_id,
        guest_key: req.guest_key, status: modeSandbox() ? "terbit" : "menunggu_tinjauan", version: 1, offer_root_id: req.id,
        dibuat_oleh: userId,
      }),
    });
    if (modeSandbox()) await kabarJastip(tx, req.pemesan_id!, {
      kind: "sistem", title: "Jastiper menjawab permintaanmu",
      body: `Lihat penawaran untuk ${req.judul} sebelum mengambil slot.`,
      href: `/jastiper/${tawaran.id}`,
    });
    return tawaran;
  });
}

/** Putusan satu listing oleh admin. Listing produksi tidak menjadi publik tanpa putusan ini. */
export async function putusModerasiPenawaran(
  offerId: string, adminUserId: string, keputusan: "setuju" | "tolak", alasanRaw: string,
) {
  const alasan = String(alasanRaw ?? "").trim();
  if (alasan.length < 5 || alasan.length > 300) throw new Error("Alasan moderasi wajib 5–300 karakter.");
  return jdb.$transaction(async (tx) => {
    const o = await tx.jastipOffer.findUniqueOrThrow({ where: { id: offerId } });
    if (o.status !== "menunggu_tinjauan") throw new Error("Listing sudah diputus atau tidak menunggu tinjauan.");
    if (o.dibuat_oleh === adminUserId) throw new Error("Admin tidak boleh meninjau listing miliknya sendiri.");
    if (keputusan === "setuju" && o.tenggat_slot <= new Date()) throw new Error("Batas penawaran sudah lewat; listing tidak boleh diterbitkan.");
    const status = keputusan === "tolak" ? "ditutup" : o.jenis === "request_jastip" && !o.jastiper_id ? "draf" : "terbit";
    const berubah = await tx.jastipOffer.updateMany({
      where: { id: o.id, status: "menunggu_tinjauan" },
      data: { status, moderasi_oleh: adminUserId, moderasi_alasan: alasan, moderasi_at: new Date() },
    });
    if (berubah.count !== 1) throw new Error("Listing telah diputus oleh admin lain.");
    if (keputusan === "tolak" && o.offer_root_id && o.jenis === "request_jastip") {
      await tx.jastipOffer.updateMany({ where: { id: o.offer_root_id, status: "ditutup" }, data: { status: "draf" } });
    }
    const hrefKreator = keputusan === "tolak" ? "/jastiper"
      : o.jenis === "request_jastip" && !o.jastiper_id ? `/jastiper/permintaan/${o.id}`
      : `/jastiper/${o.id}`;
    if (o.dibuat_oleh) await kabarJastip(tx, o.dibuat_oleh, {
      kind: "sistem", title: keputusan === "setuju" ? "Listing Jastip disetujui" : "Listing Jastip ditolak",
      body: alasan, href: hrefKreator,
    });
    if (keputusan === "setuju" && o.jenis === "request_jastip" && o.jastiper_id && o.pemesan_id) {
      await kabarJastip(tx, o.pemesan_id, {
        kind: "sistem", title: "Jastiper menjawab permintaanmu",
        body: `Lihat penawaran untuk ${o.judul} sebelum mengambil slot.`, href: `/jastiper/${o.id}`,
      });
    }
    return { status };
  });
}

/** Akar penawaran — kuota selalu dihitung di akar (versi harga tidak punya antrean sendiri). */
export function rootId(o: JastipOfferRow): string {
  return o.offer_root_id ?? o.id;
}

/**
 * Kunci idempotensi hanya boleh mengembalikan pesanan milik pemanggil untuk penawaran yang sama.
 * Tanpa cek ini, kunci tebakan/bocor bisa membuka pesanan pengguna lain (ID ikut terkirim).
 * Pesan galat sengaja tidak memuat ID pesanan/penawaran.
 */
function pastikanIdemMilik(order: JastipOrderRow, pemesanUserId: string, offerId: string): void {
  if (order.pemesan_id !== pemesanUserId || order.offer_id !== offerId) {
    throw new Error("Kunci idempotensi tidak cocok untuk penawaran ini.");
  }
}

/** Pemesan mengambil slot & membuat pesanan. Kuota dipakai compare-and-set (RC-01). */
export async function terimaPenawaran(
  pemesanUserId: string, offerId: string, idemRaw: unknown, db: JastipDb = jdb,
): Promise<{ order: JastipOrderRow; baru: boolean }> {
  const idem = validIdem(idemRaw);
  const lama = await db.jastipOrder.findUnique({ where: { idempotency_key: idem } });
  if (lama) {
    pastikanIdemMilik(lama, pemesanUserId, offerId);
    return { order: lama, baru: false };
  }

  try {
    const order = await db.$transaction(async (tx) => {
      const o = await tx.jastipOffer.findUnique({ where: { id: offerId } });
      if (!o || o.status !== "terbit") throw new Error("Penawaran tidak tersedia.");
      if (!o.jastiper_id) throw new Error("Penawaran belum punya Jastiper.");
      const profilJastiper = await tx.jastiperProfile.findUnique({ where: { id: o.jastiper_id } });
      if (profilJastiper?.user_id === pemesanUserId) throw new Error("Jastiper tidak dapat memesan penawarannya sendiri.");
      if (o.pemesan_id && o.pemesan_id !== pemesanUserId) throw new Error("Penawaran ini untuk pemesan lain.");
      if (o.tenggat_slot <= new Date()) throw new Error("Tenggat pengambilan slot sudah lewat.");

      const sudah = await tx.jastipOrder.count({ where: { offer_id: o.id, pemesan_id: pemesanUserId } });
      const aktif = await tx.jastipOrder.count({
        where: { pemesan_id: pemesanUserId, status: { in: [...STATUS_AKTIF] } },
      });
      const cek = periksaPemesan(aktif, sudah);
      if (!cek.boleh) throw new Error(cek.alasan ?? "Batas pesanan pemesan tercapai.");

      const root = await tx.jastipOffer.findUniqueOrThrow({ where: { id: rootId(o) } });
      const q = await tx.jastipOffer.updateMany({
        where: { id: root.id, kuota_terpakai: { lt: root.kuota } },
        data: { kuota_terpakai: { increment: 1 } },
      });
      if (q.count !== 1) throw new Error("Kuota habis.");
      const rootSesudah = await tx.jastipOffer.findUniqueOrThrow({ where: { id: root.id } });
      // Open Jastip tetap terlihat sampai kuota habis; Minta Titip ditutup setelah satu penerimaan.
      const statusOffer = o.jenis === "open_jastip"
        ? (rootSesudah.kuota_terpakai >= rootSesudah.kuota ? "ditutup" : "terbit")
        : "diterima";
      await tx.jastipOffer.updateMany({ where: { id: root.id }, data: { status: statusOffer } });

      const dibuat = await tx.jastipOrder.create({
        data: {
          invoice: invoiceJastip(), offer_id: o.id, offer_version: o.version,
          pemesan_id: pemesanUserId, jastiper_id: o.jastiper_id, jenis: o.jenis,
          status: STATUS.menunggu_pembayaran, total_dana: o.total,
          idempotency_key: idem,
        },
      });
      await kabarJastip(tx, o.pemesan_id ?? pemesanUserId, {
        kind: "sistem", title: "Slot Jastip berhasil diambil",
        body: `Selesaikan pembayaran Dana Jastip ${ringkasBiaya({
          harga_barang: o.harga_barang, jasa_jastiper: o.jasa_jastiper, biaya_layanan: o.biaya_layanan,
          ongkir: o.ongkir, biaya_pembayaran: o.biaya_pembayaran, total: o.total,
          sandbox: true, catatan: [],
        })}`, href: `/jastiper/${dibuat.id}`,
      });
      return dibuat;
    });
    return { order, baru: true };
  } catch (e) {
    const ada = await db.jastipOrder.findUnique({ where: { idempotency_key: idem } });
    if (ada) {
      pastikanIdemMilik(ada, pemesanUserId, offerId);
      return { order: ada, baru: false };
    }
    throw e;
  }
}

/** Ajuan perubahan harga: versi baru + status menunggu persetujuan. TIDAK bisa dari sedang_membeli. */
export async function ajukanHarga(
  orderId: string, jastiperUserId: string, biaya: MasukanBiaya, alasanRaw: string, idemRaw: unknown,
): Promise<{ order: JastipOrderRow; baru: boolean }> {
  validIdem(idemRaw);
  const alasan = String(alasanRaw ?? "").trim();
  if (!alasan) throw new Error("Alasan perubahan harga wajib diisi.");
  const r = hitungBiaya(biaya);
  const profil = await jdb.jastiperProfile.findUnique({ where: { user_id: jastiperUserId } });
  const order = await ambilOrder(jdb, orderId);
  if (!profil || order.jastiper_id !== profil.id) throw new Error("Hanya Jastiper pemilik pesanan yang bisa mengajukan harga.");

  // Idempoten: ajuan yang sama tidak membuat versi baru dua kali.
  if (order.status === STATUS.menunggu_persetujuan_harga) {
    const s = await jdb.jastipOffer.findUnique({ where: { id: order.offer_id } });
    if (s?.alasan_perubahan === alasan && s.total === r.total && s.version === order.offer_version) {
      return { order, baru: false };
    }
    throw new Error("Masih ada perubahan harga yang menunggu persetujuan.");
  }
  if (order.status !== STATUS.menunggu_pembelian) throw new Error("Perubahan harga hanya sebelum barang dibeli.");
  if (selisihHarga(order.total_dana, r.total) === 0) throw new Error("Total harga tidak berubah.");

  const lama = await jdb.jastipOffer.findUnique({ where: { id: order.offer_id } });
  if (!lama) throw new Error("Penawaran pesanan tidak ditemukan.");

  return jdb.$transaction(async (tx) => {
    const versi = await tx.jastipOffer.create({
      data: dataOffer({ judul: lama.judul, foto_url: lama.foto_url, kuota: lama.kuota,
        tenggat_slot: lama.tenggat_slot, tenggat_event: lama.tenggat_event, biaya }, r, {
        jenis: lama.jenis, jastiper_id: lama.jastiper_id, pemesan_id: lama.pemesan_id,
        guest_key: lama.guest_key, order_id: order.id, offer_root_id: rootId(lama),
        version: lama.version + 1, status: "diganti", alasan_perubahan: alasan,
        dibuat_oleh: jastiperUserId,
      }),
    });
    const ubah = await tx.jastipOrder.updateMany({
      where: { id: order.id, status: STATUS.menunggu_pembelian },
      data: {
        status: STATUS.menunggu_persetujuan_harga, alasan_harga: alasan,
        offer_id: versi.id, offer_version: versi.version, setuju_harga_at: null, updated_at: new Date(),
      },
    });
    if (ubah.count !== 1) throw new Error("Status pesanan berubah saat mengajukan harga.");
    await tx.jastipOffer.updateMany({ where: { id: lama.id }, data: { status: "diganti" } });
    await kabarJastip(tx, order.pemesan_id, {
      kind: "sistem", title: "Perubahan harga menunggu persetujuan",
      body: `${alasan} — total baru ${ringkasBiaya({ ...r })}. Setujui & bayar tambahan sebelum barang dibeli.`,
      href: `/jastiper/${order.id}`,
    });
    const hasil = await tx.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    return { order: hasil, baru: true };
  });
}

/** Pemesan setuju. Bila ada selisih naik, pembayaran tambahan wajib lunas lebih dulu. */
export async function setujuiHarga(
  orderId: string, pemesanUserId: string, idemRaw: unknown,
): Promise<{ status: string; order: JastipOrderRow }> {
  const idem = validIdem(idemRaw);
  return jdb.$transaction(async (tx) => {
    const o = await ambilOrder(tx, orderId);
    if (o.pemesan_id !== pemesanUserId) throw new Error("Hanya pemesan yang bisa menyetujui harga.");
    if (o.payout_status === "ditahan") throw new Error("Pesanan sedang ditinjau untuk pengembalian dana.");
    if (o.status !== STATUS.menunggu_persetujuan_harga) throw new Error("Tidak ada ajuan harga yang menunggu.");
    const offer = await tx.jastipOffer.findUniqueOrThrow({ where: { id: o.offer_id } });
    if (!o.setuju_harga_at) {
      const r = await tx.jastipOrder.updateMany({
        where: { id: o.id, status: STATUS.menunggu_persetujuan_harga, setuju_harga_at: null },
        data: { setuju_harga_at: new Date(), updated_at: new Date() },
      });
      if (r.count !== 1) throw new Error("Persetujuan sudah dicatat.");
    }
    const selisih = selisihHarga(o.total_dana, offer.total);
    // `tambahan_dibayar` bersifat kumulatif lintas versi. Bandingkan dana yang
    // benar-benar masih ditahan agar pembayaran T2 tidak melunasi kenaikan T3.
    if (selisih > 0 && o.dana_ditahan < offer.total) {
      return { status: "menunggu_pembayaran_tambahan", order: await ambilOrder(tx, o.id) };
    }
    if (selisih < 0) {
      if (!modeSandbox()) throw new Error("Pengembalian selisih ke pembayaran asli belum tersedia.");
      await kembalikanDana(tx, o.id, -selisih, idem, "Harga turun — selisih kembali ke Dana Jastip", JENIS_LEDGER.dikurangi);
    }
    const selesai = await transisi(tx, o.id, STATUS.menunggu_persetujuan_harga,
      STATUS.menunggu_pembelian, "pemesan", { total_dana: offer.total, updated_at: new Date() });
    return { status: "disetujui", order: selesai };
  });
}

/** Pemesan tolak → refund penuh satu tindakan (RC-03: menang atas transisi beli). */
export async function tolakHarga(orderId: string, pemesanUserId: string, idemRaw: unknown) {
  return jdb.$transaction(async (tx) => {
    const o = await ambilOrder(tx, orderId);
    if (o.pemesan_id !== pemesanUserId) throw new Error("Hanya pemesan yang bisa menolak harga.");
    return refundSatuTindakan(tx, o, "Tawaran perubahan harga ditolak pemesan", "pemesan", validIdem(idemRaw), pemesanUserId);
  });
}

/** Refund / stok habis = SATU transaksi: status, ledger, kuota, kabar (AC-10). Idempoten. */
export async function refundSatuTindakan(
  db: JastipDb, order: JastipOrderRow, alasan: string, pelaku: "pemesan" | "sistem" | "admin", idem: string,
  pelakuId: string = pelaku,
): Promise<"batal" | "sudah" | "diajukan"> {
  if (order.status === STATUS.batal_refund) return "sudah";
  if (!statusBisaRefund(order.status)) throw new Error("Pesanan sudah melewati tahap pembelian; gunakan sengketa.");
  if (order.dana_ditahan > 0 && !modeSandbox()) {
    const lama = await db.jastipRefundRequest.findUnique({ where: { order_id: order.id } });
    if (lama) return "diajukan";
    const tagihanAktif = await db.jastipPaymentIntent.findFirst({
      where: { order_id: order.id, status: { in: ["menyiapkan", "menunggu"] } },
    });
    if (tagihanAktif) {
      throw new Error("Tagihan DOKU masih aktif; status pembayaran harus diverifikasi sebelum refund diajukan.");
    }
    if (order.payout_status === "dicairkan") throw new Error("Dana sudah dicairkan; hubungi Admin Sengketa.");
    await db.jastipRefundRequest.create({
      data: { order_id: order.id, diminta_oleh: pelakuId, alasan,
        nominal_dana: order.dana_ditahan, status: "menunggu_provider", idempotency_key: idem },
    });
    await db.jastipOrder.updateMany({
      where: { id: order.id, payout_status: { not: "dicairkan" } },
      data: { payout_status: "ditahan", updated_at: new Date() },
    });
    await kabarPengurusJastip(db, {
      kind: "sistem", title: "Refund Jastip menunggu verifikasi penyedia",
      body: `Pesanan ${order.id}: ${alasan}`, href: "/admin/jastiper",
    });
    await kabarJastip(db, order.pemesan_id, {
      kind: "sistem", title: "Permintaan pengembalian dana diterima",
      body: "Pencairan dibekukan. Dana belum dikembalikan; menunggu verifikasi penyedia pembayaran.",
      href: `/jastiper/${order.id}`,
    });
    return "diajukan";
  }
  if (!modeSandbox()) {
    const intent = await db.jastipPaymentIntent.findFirst({ where: { order_id: order.id } });
    if (intent) {
      throw new Error("Tagihan DOKU pernah dibuat; status pembayaran harus diverifikasi sebelum pembatalan.");
    }
  }
  const ubah = await transisiDariBanyak(db, order.id,
    [STATUS.menunggu_pembayaran, STATUS.menunggu_pembelian, STATUS.menunggu_persetujuan_harga],
    STATUS.batal_refund, pelaku, { batal_alasan: alasan });
  if (!ubah) return "sudah";
  if (order.dana_ditahan > 0) {
    await kembalikanDana(db, order.id, order.dana_ditahan, idem, alasan);
  }
  const o = await db.jastipOffer.findUnique({ where: { id: order.offer_id } });
  if (o) {
    await db.jastipOffer.updateMany({
      where: { id: rootId(o), kuota_terpakai: { gt: 0 } },
      data: { kuota_terpakai: { decrement: 1 } },
    });
  }
  await kabarJastip(db, order.pemesan_id, {
    kind: "sistem", title: order.dana_ditahan > 0 ? "Pesanan Jastip dibatalkan & dana dikembalikan" : "Pesanan Jastip dibatalkan",
    body: alasan, href: `/jastiper/${order.id}`,
  });
  return "batal";
}

export async function tandaiStokHabisAtauRefund(
  orderId: string, alasanRaw: string, idemRaw: unknown, pelaku: "sistem" | "admin" | "pemesan" = "sistem",
  adminUserId?: string,
): Promise<"batal" | "sudah" | "diajukan"> {
  const alasan = String(alasanRaw ?? "").trim();
  if (!alasan) throw new Error("Alasan stok habis / refund wajib diisi.");
  return jdb.$transaction(async (tx) => {
    const o = await ambilOrder(tx, orderId);
    if (pelaku === "admin") {
      if (!adminUserId) throw new Error("Identitas Admin Sengketa tidak tersedia.");
      const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: o.jastiper_id } });
      if (o.pemesan_id === adminUserId || profil.user_id === adminUserId) {
        throw new Error("Pengurus tidak boleh membatalkan pesanan Jastip miliknya sendiri.");
      }
    }
    return refundSatuTindakan(tx, o, alasan, pelaku, validIdem(idemRaw), adminUserId ?? pelaku);
  });
}

/** Pemesan mengajukan batal sebelum pembelian; uang nyata tetap ditahan sampai provider memverifikasi refund. */
export async function ajukanBatalPemesan(orderId: string, pemesanUserId: string, idemRaw: unknown) {
  return jdb.$transaction(async (tx) => {
    const o = await ambilOrder(tx, orderId);
    if (o.pemesan_id !== pemesanUserId) throw new Error("Hanya pemesan yang dapat membatalkan pesanannya.");
    return refundSatuTindakan(tx, o, "Pembatalan diminta pemesan sebelum pembelian", "pemesan",
      validIdem(idemRaw), pemesanUserId);
  });
}

/** Jastiper mulai beli. Gerbang keras: lunas, disetujui, kuota tersedia (RC-03). */
export async function mulaiPembelian(orderId: string, jastiperUserId: string, idemRaw: unknown): Promise<JastipOrderRow> {
  validIdem(idemRaw);
  const profil = await jdb.jastiperProfile.findUnique({ where: { user_id: jastiperUserId } });
  const o = await ambilOrder(jdb, orderId);
  if (!profil || o.jastiper_id !== profil.id) throw new Error("Hanya Jastiper pemilik pesanan yang bisa mulai beli.");
  if (o.status === STATUS.menunggu_persetujuan_harga) {
    await catatPelanggaranHarga(o, jastiperUserId);
    throw new Error("Perubahan harga belum disetujui & dibayar tambahan. Pencairan dibekukan.");
  }
  if (o.status !== STATUS.menunggu_pembelian) throw new Error("Pesanan tidak siap untuk pembelian.");
  if (o.payout_status === "ditahan") throw new Error("Pesanan sedang ditinjau untuk pengembalian dana.");
  if (o.dana_ditahan < o.total_dana) throw new Error("Dana Jastip belum lunas & ditahan.");
  const offer = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: o.offer_id } });
  const root = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: rootId(offer) } });
  if (root.kuota_terpakai > root.kuota) throw new Error("Kuota penawaran tidak tersedia.");

  return jdb.$transaction(async (tx) => {
    const hasil = await transisi(tx, o.id, STATUS.menunggu_pembelian, STATUS.sedang_membeli, "jastiper", {
      menunggu_pembelian_at: new Date(), bukti_due_at: tenggatBukti(), updated_at: new Date(),
    }, { payout_status: { not: "ditahan" }, dana_ditahan: { gte: o.total_dana } });
    await kabarJastip(tx, o.pemesan_id, {
      kind: "sistem", title: "Jastiper mulai membeli",
      body: "Bukti Beli wajib diunggah sebelum tenggat.", href: `/jastiper/${o.id}`,
    });
    return hasil;
  });
}

/** Beli sebelum persetujuan harga = pelanggaran K3: dana dibekukan + Kabar ke pengurus (F4). */
export async function catatPelanggaranHarga(o: JastipOrderRow, jastiperUserId: string): Promise<void> {
  await jdb.$transaction(async (tx) => {
    await tx.jastipOrder.updateMany({
      where: { id: o.id, payout_status: { in: ["belum"] } },
      data: { payout_status: "ditahan", updated_at: new Date() },
    });
    await kabarJastip(tx, o.pemesan_id, {
      kind: "sistem", title: "Ada pelanggaran harga pada pesanan",
      body: "Jastiper mencoba membeli sebelum persetujuan. Dana dibekukan untuk pemeriksaan.",
      href: `/jastiper/${o.id}`,
    });
    await kabarPengurusJastip(tx, {
      kind: "sistem", title: "Pelanggaran harga Jastiper",
      body: `Order ${o.id} oleh user ${jastiperUserId} — pencairan dibekukan.`,
      href: `/admin/jastip`,
    });
  });
}
