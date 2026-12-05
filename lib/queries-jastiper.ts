import "server-only";
// Query BACA Jastiper. Tidak menulis apa pun dan tidak mengubah lib/queries.ts (milik Core Discovery).
// Semua nominal rupiah; Dana Jastip tidak pernah dibaca dari Saldo/Dompet.

import { jdb, type JastipOfferRow, type JastipOrderRow } from "./domain/jastiper/db";
import { STATUS_AKTIF } from "./domain/jastiper/penawaran";
import { saldoDariLedger } from "./domain/jastiper/dana";
import { STATUS } from "./domain/jastiper/aturan";

export type PenawaranRingkas = {
  id: string;
  jenis: string;
  judul: string;
  kategori: string | null;
  lokasi: string | null;
  foto_url: string;
  total: number;
  kuota: number;
  sisa_kuota: number;
  tenggat_slot: string;
  tenggat_event: string;
  status: string;
};

function ringkas(o: JastipOfferRow): PenawaranRingkas {
  return {
    id: o.id, jenis: o.jenis, judul: o.judul, kategori: o.kategori, lokasi: o.lokasi,
    foto_url: o.foto_url, total: o.total, kuota: o.kuota,
    sisa_kuota: Math.max(0, o.kuota - o.kuota_terpakai),
    tenggat_slot: o.tenggat_slot.toISOString(), tenggat_event: o.tenggat_event.toISOString(),
    status: o.status,
  };
}

/** Katalog Open Jastip untuk tamu — tanpa login (AC-01). */
export async function katalogOpenJastip(take = 24): Promise<PenawaranRingkas[]> {
  const rows = await jdb.jastipOffer.findMany({
    where: { jenis: "open_jastip", status: "terbit", tenggat_slot: { gt: new Date() } },
    orderBy: { created_at: "desc" }, take,
  });
  return rows.filter((o) => o.kuota_terpakai < o.kuota).map(ringkas);
}

export async function detailPenawaran(id: string, userId?: string): Promise<PenawaranRingkas | null> {
  const o = await jdb.jastipOffer.findFirst({
    where: { id, status: "terbit", tenggat_slot: { gt: new Date() }, OR: [
      { jenis: "open_jastip" },
      ...(userId ? [{ jenis: "request_jastip", pemesan_id: userId }] : []),
    ] },
  });
  return o ? ringkas(o) : null;
}

/** Rincian biaya penawaran — tetap dihitung server (snapshot), bukan dipercaya dari klien. */
export async function rincianPenawaran(id: string, userId?: string) {
  const o = await jdb.jastipOffer.findFirst({
    where: { id, status: "terbit", tenggat_slot: { gt: new Date() }, OR: [
      { jenis: "open_jastip" },
      ...(userId ? [{ jenis: "request_jastip", pemesan_id: userId }] : []),
    ] },
  });
  if (!o) return null;
  return {
    harga_barang: o.harga_barang, jasa_jastiper: o.jasa_jastiper,
    biaya_layanan: o.biaya_layanan, ongkir: o.ongkir,
    biaya_pembayaran: o.biaya_pembayaran, total: o.total,
    catatan_sandbox: o.catatan_sandbox,
  };
}

/** Permintaan Minta Titip milik pemesan (termasuk draft tamu dipanggil via guest_key di action). */
export async function permintaanSaya(userId: string): Promise<PenawaranRingkas[]> {
  const rows = await jdb.jastipOffer.findMany({
    where: { jenis: "request_jastip", pemesan_id: userId },
    orderBy: { created_at: "desc" }, take: 50,
  });
  return rows.map(ringkas);
}

/** Antrean permintaan yang bisa dijawab Jastiper. */
export async function permintaanTersedia(): Promise<PenawaranRingkas[]> {
  const rows = await jdb.jastipOffer.findMany({
    where: {
      jenis: "request_jastip", status: "draf", moderasi_at: { not: null },
      pemesan_id: { not: null }, tenggat_slot: { gt: new Date() },
    },
    orderBy: { created_at: "desc" }, take: 50,
  });
  return rows.map(ringkas);
}

export async function detailPermintaan(id: string): Promise<PenawaranRingkas | null> {
  const row = await jdb.jastipOffer.findFirst({
    where: {
      id, jenis: "request_jastip", status: "draf", moderasi_at: { not: null },
      pemesan_id: { not: null }, tenggat_slot: { gt: new Date() },
    },
  });
  return row ? ringkas(row) : null;
}

export type PesananRingkas = {
  id: string;
  invoice: string;
  status: string;
  jenis: string;
  total_dana: number;
  dana_ditahan: number;
  sisa_dana: number;
  payout_status: string;
  bukti_due_at: string | null;
  created_at: string;
};

function ringkasOrder(o: JastipOrderRow): PesananRingkas {
  return {
    id: o.id, invoice: o.invoice, status: o.status, jenis: o.jenis,
    total_dana: o.total_dana, dana_ditahan: o.dana_ditahan,
    sisa_dana: Math.max(0, o.total_dana + o.tambahan_dibayar - o.dibayar),
    payout_status: o.payout_status,
    bukti_due_at: o.bukti_due_at ? o.bukti_due_at.toISOString() : null,
    created_at: o.created_at.toISOString(),
  };
}

export async function pesananSaya(userId: string): Promise<PesananRingkas[]> {
  const rows = await jdb.jastipOrder.findMany({
    where: { pemesan_id: userId }, orderBy: { created_at: "desc" }, take: 50,
  });
  return rows.map(ringkasOrder);
}

export async function pesananJastiperSaya(userId: string): Promise<PesananRingkas[]> {
  const p = await jdb.jastiperProfile.findUnique({ where: { user_id: userId } });
  if (!p) return [];
  const rows = await jdb.jastipOrder.findMany({
    where: { jastiper_id: p.id }, orderBy: { created_at: "desc" }, take: 50,
  });
  return rows.map(ringkasOrder);
}

/** Detail pesanan — hanya pemesan, Jastiper pemilik, atau admin. BuktiBeli tidak pernah diungkap di sini. */
export async function detailPesanan(orderId: string, userId: string, admin = false) {
  const o = await jdb.jastipOrder.findUnique({ where: { id: orderId } });
  if (!o) return null;
  const profil = await jdb.jastiperProfile.findUnique({ where: { id: o.jastiper_id } });
  if (!admin && o.pemesan_id !== userId && profil?.user_id !== userId) return null;
  const [ledger, proof, handover, dispute, payout, offer, refund] = await Promise.all([
    jdb.jastipFundTransaction.findMany({ where: { order_id: o.id }, orderBy: { created_at: "desc" } }),
    jdb.jastipProof.findMany({ where: { order_id: o.id, status: "aktif" } }),
    jdb.jastipHandover.findUnique({ where: { order_id: o.id } }),
    jdb.jastipDispute.findFirst({ where: { order_id: o.id, status: "terbuka" } }),
    jdb.jastipPayout.findUnique({ where: { order_id: o.id } }),
    jdb.jastipOffer.findUnique({ where: { id: o.offer_id } }),
    jdb.jastipRefundRequest.findUnique({ where: { order_id: o.id } }),
  ]);
  return {
    ...ringkasOrder(o),
    peran_user: o.pemesan_id === userId ? "pemesan" : profil?.user_id === userId ? "jastiper" : "admin",
    offer_version: o.offer_version,
    alasan_harga: o.alasan_harga,
    setuju_harga_at: o.setuju_harga_at?.toISOString() ?? null,
    selesai_at: o.selesai_at?.toISOString() ?? null,
    batal_alasan: o.batal_alasan,
    saldo_ledger: saldoDariLedger(ledger),
    ledger: ledger.map((l) => ({ kind: l.kind, amount: l.amount, note: l.note, created_at: l.created_at.toISOString() })),
    // Metadata bukti saja — URL/storage key tidak dipublikasikan lewat query biasa.
    bukti: proof.map((p) => ({
      versi: p.offer_version, captured_at: p.captured_at.toISOString(),
      kota: p.kota, provinsi: p.provinsi, label: "Bukti privat — belum dipublikasikan",
    })),
    serah_terima: handover ? {
      mode: handover.mode, selesai: !!handover.selesai_at,
      dua_pihak_lengkap: !!handover.pemesan_konfirmasi_at && !!handover.jastiper_konfirmasi_at,
    } : null,
    sengketa: dispute ? { id: dispute.id, alasan: dispute.alasan, dibuka: dispute.created_at.toISOString() } : null,
    pencairan: payout ? { status: payout.status, nominal: payout.nominal } : null,
    refund: refund ? { status: refund.status, nominal_dana: refund.nominal_dana,
      dibuat: refund.created_at.toISOString() } : null,
    penawaran: offer ? ringkas(offer) : null,
  };
}

/** Antrean untuk Kantor Kongsi (perlu cek peran di lapisan action/page). */
export async function antreanAdminJastip() {
  const [aktif, sengketa, payout, profiles, intentTertahan, pendingOffers, refunds] = await Promise.all([
    jdb.jastipOrder.findMany({ where: { status: { in: [...STATUS_AKTIF] } }, orderBy: { created_at: "desc" }, take: 100 }),
    jdb.jastipDispute.findMany({ where: { status: "terbuka" }, orderBy: { created_at: "asc" }, take: 100 }),
    jdb.jastipPayout.findMany({ where: { status: "antri" }, orderBy: { created_at: "asc" }, take: 100 }),
    jdb.jastiperProfile.findMany({ where: { status: "calon" }, orderBy: { created_at: "desc" }, take: 100 }),
    jdb.jastipPaymentIntent.findMany({ where: { status: "menyiapkan", provider_request_id: { not: null } }, orderBy: { created_at: "asc" }, take: 100 }),
    jdb.jastipOffer.findMany({ where: { status: "menunggu_tinjauan" }, orderBy: { created_at: "asc" }, take: 100 }),
    jdb.jastipRefundRequest.findMany({ where: { status: "menunggu_provider" }, orderBy: { created_at: "asc" }, take: 100 }),
  ]);
  return {
    pesanan: aktif.map(ringkasOrder),
    sengketa: sengketa.map((d) => ({ id: d.id, order_id: d.order_id, alasan: d.alasan, created_at: d.created_at.toISOString() })),
    pencairan: payout.map((p) => ({ id: p.id, order_id: p.order_id, nominal: p.nominal })),
    calon_jastiper: profiles.map((p) => ({ id: p.id, user_id: p.user_id })),
    intent_tertahan: intentTertahan.map((i) => ({ id: i.id, invoice: i.invoice, bruto: i.bruto, created_at: i.created_at.toISOString() })),
    refund_menunggu: refunds.map((r) => ({ id: r.id, order_id: r.order_id,
      alasan: r.alasan, nominal_dana: r.nominal_dana, created_at: r.created_at.toISOString() })),
    listing_moderasi: pendingOffers.map((o) => ({
      id: o.id, jenis: o.jenis, judul: o.judul, deskripsi: o.deskripsi, foto_url: o.foto_url,
      kategori: o.kategori, lokasi: o.lokasi, total: o.total, kuota: o.kuota,
      tenggat_slot: o.tenggat_slot.toISOString(), dibuat_oleh: o.dibuat_oleh,
    })),
  };
}

export async function statistikJastip() {
  const [selesai, batal, aktif] = await Promise.all([
    jdb.jastipOrder.count({ where: { status: STATUS.selesai } }),
    jdb.jastipOrder.count({ where: { status: { in: [STATUS.batal_refund, STATUS.batal_sengketa] } } }),
    jdb.jastipOrder.count({ where: { status: { in: [...STATUS_AKTIF] } } }),
  ]);
  return { selesai, batal, aktif };
}
