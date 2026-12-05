import "server-only";
import { prisma } from "@/lib/db";

// Jembatan tipe untuk tabel jastip_*; cast dilakukan satu kali di sini.
// Runtime memakai PrismaClient yang sama dengan domain lainnya.

export type JastiperProfileRow = {
  id: string;
  user_id: string;
  status: string;
  rating_rata: number;
  pesanan_selesai: number;
  pembatalan: number;
  bukti_terlambat: number;
  sanksi_until: Date | null;
  disetujui_at: Date | null;
  created_at: Date;
};

export type JastipOfferRow = {
  id: string;
  jenis: string;
  jastiper_id: string | null;
  pemesan_id: string | null;
  guest_key: string | null;
  order_id: string | null;
  offer_root_id: string | null;
  version: number;
  judul: string;
  kategori: string | null;
  lokasi: string | null;
  deskripsi: string | null;
  foto_url: string;
  foto_kota: string | null;
  foto_provinsi: string | null;
  harga_barang: number;
  jasa_jastiper: number;
  biaya_layanan: number;
  ongkir: number;
  biaya_pembayaran: number;
  total: number;
  kuota: number;
  kuota_terpakai: number;
  tenggat_slot: Date;
  tenggat_event: Date;
  status: string;
  moderasi_oleh: string | null;
  moderasi_alasan: string | null;
  moderasi_at: Date | null;
  alasan_perubahan: string | null;
  catatan_sandbox: string | null;
  dibuat_oleh: string | null;
  created_at: Date;
};

export type JastipOrderRow = {
  id: string;
  invoice: string;
  offer_id: string;
  offer_version: number;
  pemesan_id: string;
  jastiper_id: string;
  jenis: string;
  status: string;
  total_dana: number;
  dana_ditahan: number;
  dibayar: number;
  tambahan_dibayar: number;
  setuju_harga_at: Date | null;
  alasan_harga: string | null;
  payout_status: string;
  menunggu_pembelian_at: Date | null;
  bukti_due_at: Date | null;
  bukti_at: Date | null;
  selesai_at: Date | null;
  batal_alasan: string | null;
  idempotency_key: string;
  created_at: Date;
  updated_at: Date;
};

export type JastipFundRow = {
  id: string;
  order_id: string;
  kind: string;
  amount: number;
  idempotency_key: string;
  note: string | null;
  sumber: string;
  created_at: Date;
};

export type JastipPaymentIntentRow = {
  id: string;
  invoice: string;
  order_id: string;
  jenis: string;
  offer_version: number;
  attempt: number;
  metode: string;
  neto_dana: number;
  biaya_doku: number;
  bruto: number;
  status: string;
  checkout_url: string | null;
  provider_request_id: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
};

export type JastipSettlementReleaseRow = {
  id: string;
  intent_id: string;
  invoice: string;
  bruto: number;
  checkout_request_id: string;
  request_id: string;
  bank_account_id: string;
  status: string;
  settlement_date: string | null;
  settlement_amount: number | null;
  response_at: Date | null;
  error: string | null;
  created_at: Date;
  updated_at: Date;
};

export type JastipPaymentEventRow = {
  id: string;
  external_id: string;
  order_id: string;
  invoice: string;
  amount: number;
  tujuan: string;
  status: string;
  payload?: unknown;
  created_at: Date;
};

export type JastipRefundRequestRow = {
  id: string;
  order_id: string;
  diminta_oleh: string;
  alasan: string;
  nominal_dana: number;
  status: string;
  idempotency_key: string;
  created_at: Date;
  updated_at: Date;
};

export type JastipProofRow = {
  id: string;
  order_id: string;
  offer_version: number;
  jastiper_id: string;
  storage_key: string;
  hash_file: string;
  captured_at: Date;
  kota: string | null;
  provinsi: string | null;
  exif_dibuang: boolean;
  status: string;
  idempotency_key: string;
  created_at: Date;
};

export type JastipHandoverRow = {
  id: string;
  order_id: string;
  mode: string;
  kode: string | null;
  resi: string | null;
  resi_foto_key: string | null;
  jastiper_konfirmasi_at: Date | null;
  pemesan_konfirmasi_at: Date | null;
  auto_confirm_at: Date | null;
  selesai_at: Date | null;
  idempotency_key: string;
  created_at: Date;
};

export type JastipDisputeRow = {
  id: string;
  order_id: string;
  pembuka_id: string;
  alasan: string;
  foto_key: string;
  status: string;
  pihak_bersalah: string | null;
  putus_oleh: string | null;
  putus_alasan: string | null;
  putus_at: Date | null;
  eskalasi_at: Date | null;
  idempotency_key: string;
  created_at: Date;
};

export type JastipPayoutRow = {
  id: string;
  order_id: string;
  jastiper_id: string;
  nominal: number;
  biaya_transfer: number;
  rekening_bank: string | null;
  rekening_nomor: string | null;
  rekening_atas_nama: string | null;
  status: string;
  idempotency_key: string;
  dibayar_at: Date | null;
  dibayar_oleh: string | null;
  referensi: string | null;
  created_at: Date;
};

export type Tabel<T> = {
  findUnique(a: { where: Record<string, unknown>; include?: unknown; select?: unknown }): Promise<T | null>;
  findUniqueOrThrow(a: { where: Record<string, unknown>; include?: unknown; select?: unknown }): Promise<T>;
  findFirst(a?: { where?: Record<string, unknown>; orderBy?: unknown; select?: unknown }): Promise<T | null>;
  findMany(a?: { where?: Record<string, unknown>; orderBy?: unknown; take?: number; select?: unknown; include?: unknown }): Promise<T[]>;
  create(a: { data: Record<string, unknown> }): Promise<T>;
  update(a: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<T>;
  updateMany(a: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  count(a?: { where?: Record<string, unknown> }): Promise<number>;
  deleteMany(a?: { where?: Record<string, unknown> }): Promise<{ count: number }>;
};

export interface JastipDb {
  jastiperProfile: Tabel<JastiperProfileRow>;
  jastipOffer: Tabel<JastipOfferRow>;
  jastipOrder: Tabel<JastipOrderRow>;
  jastipFundTransaction: Tabel<JastipFundRow>;
  jastipPaymentIntent: Tabel<JastipPaymentIntentRow>;
  jastipSettlementRelease: Tabel<JastipSettlementReleaseRow>;
  jastipPaymentEvent: Tabel<JastipPaymentEventRow>;
  jastipRefundRequest: Tabel<JastipRefundRequestRow>;
  jastipProof: Tabel<JastipProofRow>;
  jastipProofAccess: Tabel<{ id: string; proof_id: string; user_id: string; created_at: Date }>;
  jastipHandover: Tabel<JastipHandoverRow>;
  jastipDispute: Tabel<JastipDisputeRow>;
  jastipPayout: Tabel<JastipPayoutRow>;
  user: Tabel<{ id: string; name: string; email: string }>;
  staffRole: Tabel<{ user_id: string; role: string }>;
  notification: Tabel<{ id: string; user_id: string; kind: string; title: string; body: string | null; href: string | null }>;
  $transaction<T>(fn: (tx: JastipDb) => Promise<T>): Promise<T>;
}

export const jdb = prisma as unknown as JastipDb;

/** Kabar lonceng — ditulis di dalam transaksi peristiwanya (pola lib/domain/kabar-user.ts). */
export async function kabarJastip(db: JastipDb, userId: string | null | undefined, isi: {
  kind: string;
  title: string;
  body?: string | null;
  href?: string | null;
}) {
  if (!userId) return;
  await db.notification.create({
    data: {
      user_id: userId,
      kind: isi.kind,
      title: isi.title.slice(0, 140),
      body: isi.body ? isi.body.slice(0, 400) : null,
      href: isi.href ?? "/jastip",
    },
  });
}

/** Kabar ke pengurus (admin/ketua + superadmin terverifikasi) — pola kabariPengurus(). */
export async function kabarPengurusJastip(db: JastipDb, isi: {
  kind: string; title: string; body?: string | null; href?: string | null;
}) {
  const surel = (process.env.SUPERADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const [staf, superadmin] = await Promise.all([
    db.staffRole.findMany({ where: { role: { in: ["admin", "ketua"] } }, select: { user_id: true } }),
    surel.length ? db.user.findMany({ where: { email: { in: surel }, emailVerified: true }, select: { id: true } }) : [],
  ]);
  const ids = new Set([...staf.map((s) => s.user_id), ...superadmin.map((u) => u.id)]);
  for (const id of ids) await kabarJastip(db, id, isi);
}

/** Kabar ke Ketua (sengketa > E5 hari), pola kabariKetua(). */
export async function kabarKetuaJastip(db: JastipDb, isi: {
  kind: string; title: string; body?: string | null; href?: string | null;
}) {
  const surel = (process.env.SUPERADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const [staf, superadmin] = await Promise.all([
    db.staffRole.findMany({ where: { role: "ketua" }, select: { user_id: true } }),
    surel.length ? db.user.findMany({ where: { email: { in: surel }, emailVerified: true }, select: { id: true } }) : [],
  ]);
  const ids = new Set([...staf.map((s) => s.user_id), ...superadmin.map((u) => u.id)]);
  for (const id of ids) await kabarJastip(db, id, isi);
}
