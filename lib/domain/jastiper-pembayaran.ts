import "server-only";
import {
  PENANDA_SANDBOX,
  KONSTANTA_JASTIP_SANDBOX,
  buatTagihanSandbox,
  cekTagihanSandbox,
  resetTagihanSandbox,
  type JenisTagihanJastip,
  type StatusTagihanJastip,
  type TagihanSandbox,
} from "@/lib/payment/jastiper-sandbox";

// ============================================================
// Dana Jastip = uang RUPIAH PER PESANAN, dicatat di ledger sendiri.
//
// Pemisahan dana (PRD §8, keputusan K2) TIDAK bisa dinegosiasi:
// - modul ini TIDAK mengimpor prisma, pundi, belanja, atau bayar-langsung;
// - TIDAK ada `balance` / `wallet` / `topup` yang disentuh;
// - satu-satunya sumber dana adalah tagihan sandbox → ledger `jastip_fund`.
//
// Semua state in-memory (sandbox Fase 1). Backend/Prisma akan mengganti gudang
// ini dengan tabel + `SELECT … FOR UPDATE` saat keputusan Tara ditandatangani.
// Di sini kunci per-order mensimulasikan transaksi serializable untuk uji race.
// ============================================================

export const ERR = {
  ORDER_TIDAK_ADA: "ERR_ORDER_TIDAK_ADA",
  STATUS_TIDAK_IZIN: "ERR_STATUS_TIDAK_IZIN",
  NOMINAL_TIDAK_VALID: "ERR_NOMINAL_TIDAK_VALID",
  HARGA_BELUM_LUNAS: "ERR_HARGA_BELUM_LUNAS",
  HARGA_TURUN: "ERR_HARGA_TURUN",
  DANA_BELUM_DITAHAN: "ERR_DANA_BELUM_DITAHAN",
  DANA_TIDAK_ADA: "ERR_DANA_TIDAK_ADA",
  PAYOUT_DITAHAN: "ERR_PAYOUT_DITAHAN",
  PAYOUT_GANDA: "ERR_PAYOUT_GANDA",
  SUDAH_DICAIRKAN: "ERR_SUDAH_DICAIRKAN",
  SENGKETA_TIDAK_AKTIF: "ERR_SENGKETA_TIDAK_AKTIF",
  FOTO_SENGKETA_WAJIB: "ERR_FOTO_SENGKETA_WAJIB",
  ALASAN_WAJIB: "ERR_ALASAN_WAJIB",
  ADMIN_TERLIBAT: "ERR_ADMIN_TERLIBAT",
  REKENING_WAJIB: "ERR_REKENING_WAJIB",
} as const;

export type StatusOrderJastip =
  | "menunggu_pembayaran"
  | "menunggu_pembelian"
  | "menunggu_persetujuan_harga"
  | "sedang_membeli"
  | "menunggu_serah_terima"
  | "bukti_terlambat"
  | "selesai"
  | "batal_refund"
  | "batal_sengketa";

export type JenisLedgerJastip = "masuk" | "dikembalikan" | "dicairkan";

export type EntriLedgerJastip = {
  id: string;
  orderId: string;
  jenis: JenisLedgerJastip;
  nominal: number;
  idempotencyKey: string;
  invoice: string | null;
  dibuatAt: number;
};

export type PerubahanHargaJastip = {
  idempotencyKey: string;
  totalBaru: number;
  alasan: string;
  disetujui: boolean;
  tambahanLunas: boolean;
  invoiceTambahan: string | null;
};

export type SengketaJastip = {
  aktif: boolean;
  idempotencyKey: string | null;
  putusan: "sah" | "batal" | null;
  putusOleh: string | null;
  alasan: string | null;
};

export type StatusPayout = "belum" | "ditahan" | "dicairkan";

export type OrderJastip = {
  orderId: string;
  pemesanId: string;
  jastiperId: string;
  /** Snapshot total Dana Jastip yang harus masuk (pokok + persetujuan tambahan). */
  totalDana: number;
  status: StatusOrderJastip;
  danaDitahan: number;
  ledger: EntriLedgerJastip[];
  perubahanHarga: PerubahanHargaJastip | null;
  sengketa: SengketaJastip;
  payoutStatus: StatusPayout;
  payoutIdempotencyKey: string | null;
  payoutNominal: number;
  kunciAksi: Set<string>;
  notifikasi: string[];
};

const gudangOrder = new Map<string, OrderJastip>();
const antreanKunci = new Map<string, Promise<void>>();

/** Kunci per-order: mensimulasikan `SELECT … FOR UPDATE` agar race tetap serial. */
async function denganKunci<T>(orderId: string, fn: () => Promise<T> | T): Promise<T> {
  const sebelum = antreanKunci.get(orderId) ?? Promise.resolve();
  let lepas!: () => void;
  const gerbang = new Promise<void>((resolve) => {
    lepas = resolve;
  });
  const rantai = sebelum.then(() => gerbang);
  antreanKunci.set(orderId, rantai);
  await sebelum;
  try {
    return await fn();
  } finally {
    lepas();
    if (antreanKunci.get(orderId) === rantai) antreanKunci.delete(orderId);
  }
}

function wajibOrder(orderId: string): OrderJastip {
  const o = gudangOrder.get(orderId);
  if (!o) throw new Error(ERR.ORDER_TIDAK_ADA);
  return o;
}

function tulisLedger(
  o: OrderJastip,
  jenis: JenisLedgerJastip,
  nominal: number,
  idempotencyKey: string,
  invoice: string | null,
): void {
  o.ledger.push({
    id: `${o.orderId}-${jenis}-${o.ledger.length + 1}`,
    orderId: o.orderId,
    jenis,
    nominal,
    idempotencyKey,
    invoice,
    dibuatAt: Date.now(),
  });
}

/** Reset seluruh state sandbox. Hanya untuk uji antar skenario. */
export function resetSandboxJastip(): void {
  gudangOrder.clear();
  antreanKunci.clear();
  resetTagihanSandbox();
}

export function lihatOrderJastip(orderId: string): OrderJastip | null {
  const o = gudangOrder.get(orderId);
  if (!o) return null;
  return {
    ...o,
    ledger: [...o.ledger],
    perubahanHarga: o.perubahanHarga ? { ...o.perubahanHarga } : null,
    sengketa: { ...o.sengketa },
    kunciAksi: new Set(o.kunciAksi),
    notifikasi: [...o.notifikasi],
  };
}

export function buatOrderJastip(i: {
  orderId: string;
  pemesanId: string;
  jastiperId: string;
  totalDana: number;
}): OrderJastip {
  if (!Number.isInteger(i.totalDana) || i.totalDana <= 0) throw new Error(ERR.NOMINAL_TIDAK_VALID);
  if (gudangOrder.has(i.orderId)) throw new Error("orderId sudah ada di sandbox.");
  const o: OrderJastip = {
    orderId: i.orderId,
    pemesanId: i.pemesanId,
    jastiperId: i.jastiperId,
    totalDana: i.totalDana,
    status: "menunggu_pembayaran",
    danaDitahan: 0,
    ledger: [],
    perubahanHarga: null,
    sengketa: { aktif: false, idempotencyKey: null, putusan: null, putusOleh: null, alasan: null },
    payoutStatus: "belum",
    payoutIdempotencyKey: null,
    payoutNominal: 0,
    kunciAksi: new Set<string>(),
    notifikasi: [],
  };
  gudangOrder.set(i.orderId, o);
  return lihatOrderJastip(i.orderId)!;
}

/**
 * Tagih Dana Jastip. Nominal dihitung SERVER dari snapshot penawaran, bukan input user.
 * `pokok` = totalDana; `tambahan` = totalBaru − totalDana (hanya setelah pemesan setuju).
 */
export function tagihJastip(i: {
  orderId: string;
  jenis: JenisTagihanJastip;
  idempotencyKey: string;
  now?: number;
}): TagihanSandbox {
  const o = wajibOrder(i.orderId);
  if (i.jenis === "pokok") {
    if (o.status !== "menunggu_pembayaran") throw new Error(ERR.STATUS_TIDAK_IZIN);
    return buatTagihanSandbox({
      orderId: i.orderId,
      jenis: "pokok",
      amount: o.totalDana,
      idempotencyKey: i.idempotencyKey,
      now: i.now,
    });
  }
  const ph = o.perubahanHarga;
  if (!ph || !ph.disetujui || ph.tambahanLunas) throw new Error(ERR.HARGA_BELUM_LUNAS);
  const selisih = ph.totalBaru - o.totalDana;
  if (selisih <= 0) throw new Error(`${ERR.HARGA_TURUN} ${PENANDA_SANDBOX} — D7 (harga turun belum diputus)`);
  return buatTagihanSandbox({
    orderId: i.orderId,
    jenis: "tambahan",
    amount: selisih,
    idempotencyKey: i.idempotencyKey,
    now: i.now,
  });
}

/** Notifikasi lunas. Idempoten menurut invoice; nominal harus cocok dengan tagihan. */
export async function prosesLunasTagihan(
  invoice: string,
  amount: number,
  channel: string | null,
): Promise<"lunas" | "sudah" | "tolak"> {
  const t = cekTagihanSandbox(invoice);
  if (!t || t.status !== "SUCCESS" || t.amount !== amount) return "tolak";
  return denganKunci(t.orderId, async () => {
    const o = wajibOrder(t.orderId);
    const kunci = `lunas:${invoice}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    if (t.jenis === "pokok") {
      if (o.status !== "menunggu_pembayaran") return "tolak";
    } else {
      const ph = o.perubahanHarga;
      if (!ph || !ph.disetujui || ph.tambahanLunas || o.status !== "menunggu_persetujuan_harga") return "tolak";
    }

    o.kunciAksi.add(kunci);
    tulisLedger(o, "masuk", t.amount, kunci, invoice);
    o.danaDitahan += t.amount;
    if (t.jenis === "pokok") {
      o.status = "menunggu_pembelian";
    } else {
      const ph = o.perubahanHarga!;
      ph.tambahanLunas = true;
      ph.invoiceTambahan = invoice;
      o.totalDana = ph.totalBaru;
      o.status = "menunggu_pembelian";
    }
    const kanal = channel && /^[A-Za-z0-9_-]{1,32}$/.test(channel) ? channel : "sandbox";
    o.notifikasi.push(`Dana Jastip lunas (${t.jenis}): ${invoice} via ${kanal}`);
    return "lunas";
  });
}

/** FAILED/EXPIRED: tidak ada mutasi dana sama sekali. */
export async function prosesGagalTagihan(
  invoice: string,
  status: Extract<StatusTagihanJastip, "FAILED" | "EXPIRED">,
): Promise<"gagal" | "sudah"> {
  const t = cekTagihanSandbox(invoice);
  if (!t) return "sudah";
  return denganKunci(t.orderId, async () => {
    const o = wajibOrder(t.orderId);
    const kunci = `gagal:${invoice}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    o.kunciAksi.add(kunci);
    o.notifikasi.push(`Tagihan ${invoice} ${status.toLowerCase()}; dana tidak ditahan.`);
    return "gagal";
  });
}

/** Ajuan harga naik: alasan wajib, versi baru, status menunggu persetujuan. */
export async function ajukanPerubahanHarga(i: {
  orderId: string;
  totalBaru: number;
  alasan: string;
  idempotencyKey: string;
}): Promise<"diajukan" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    const kunci = `harga:${i.idempotencyKey}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    if (!["menunggu_pembelian", "menunggu_persetujuan_harga"].includes(o.status)) throw new Error(ERR.STATUS_TIDAK_IZIN);
    if (!Number.isInteger(i.totalBaru) || i.totalBaru <= o.totalDana) throw new Error(`${ERR.HARGA_TURUN} ${PENANDA_SANDBOX} — D7`);
    if (!i.alasan.trim()) throw new Error(ERR.ALASAN_WAJIB);
    o.kunciAksi.add(kunci);
    o.perubahanHarga = {
      idempotencyKey: i.idempotencyKey,
      totalBaru: i.totalBaru,
      alasan: i.alasan.trim(),
      disetujui: false,
      tambahanLunas: false,
      invoiceTambahan: null,
    };
    o.status = "menunggu_persetujuan_harga";
    o.notifikasi.push(`Harga naik diajukan: ${i.orderId} → Rp${i.totalBaru}. Menunggu persetujuan pemesan.`);
    return "diajukan";
  });
}

/**
 * Setuju saja BELUM cukup untuk beli. Status baru kembali ke `menunggu_pembelian`
 * setelah pembayaran tambahan lunas (prosesLunasTagihan).
 */
export async function setujuPerubahanHarga(i: { orderId: string; idempotencyKey: string }): Promise<"disetujui" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    const kunci = `setuju:${i.idempotencyKey}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    if (o.status !== "menunggu_persetujuan_harga" || !o.perubahanHarga) throw new Error(ERR.STATUS_TIDAK_IZIN);
    o.kunciAksi.add(kunci);
    o.perubahanHarga.disetujui = true;
    o.notifikasi.push("Harga disetujui; pembayaran tambahan wajib sebelum membeli.");
    return "disetujui";
  });
}

/** Tolak harga naik → refund penuh dalam satu tindakan. */
export async function tolakPerubahanHarga(i: {
  orderId: string;
  idempotencyKey: string;
}): Promise<"refund" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    if (o.status !== "menunggu_persetujuan_harga") throw new Error(ERR.STATUS_TIDAK_IZIN);
    return refundAtomik(o, `tolak-${i.idempotencyKey}`, "harga naik ditolak pemesan", "batal_refund");
  });
}

const STATUS_SEBELUM_BELI: StatusOrderJastip[] = [
  "menunggu_pembayaran",
  "menunggu_pembelian",
  "menunggu_persetujuan_harga",
];

/** Refund atomik: status + ledger + lepas hold + Kabar, atau rollback seluruhnya. */
function refundAtomik(
  o: OrderJastip,
  idempotencyKey: string,
  alasan: string,
  statusAkhir: StatusOrderJastip,
  statusDiizinkan: StatusOrderJastip[] = STATUS_SEBELUM_BELI,
): "refund" | "sudah" {
  const kunci = `refund:${idempotencyKey}`;
  if (o.kunciAksi.has(kunci)) return "sudah";
  if (o.payoutStatus === "dicairkan") throw new Error(ERR.SUDAH_DICAIRKAN);
  if (!statusDiizinkan.includes(o.status)) throw new Error(ERR.STATUS_TIDAK_IZIN);

  const nominal = o.danaDitahan;
  o.kunciAksi.add(kunci);
  o.status = statusAkhir;
  if (nominal > 0) tulisLedger(o, "dikembalikan", nominal, kunci, null);
  o.danaDitahan = 0;
  o.notifikasi.push(`Dana Jastip dikembalikan untuk ${o.orderId}: ${alasan}`);
  return "refund";
}

/** Satu tindakan stok habis / refund (PRD §5.3). Idempoten. */
export async function tandaiStokHabisAtauRefund(i: {
  orderId: string;
  alasan: string;
  idempotencyKey: string;
}): Promise<"refund" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    return refundAtomik(o, i.idempotencyKey, i.alasan || "stok habis", "batal_refund");
  });
}

/** Gerbang keras: tidak boleh `sedang_membeli` sebelum tambahan lunas. */
export async function mulaiPembelian(i: {
  orderId: string;
  idempotencyKey: string;
}): Promise<"membeli" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    const kunci = `membeli:${i.idempotencyKey}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    const ph = o.perubahanHarga;
    if (ph && (!ph.disetujui || !ph.tambahanLunas)) throw new Error(ERR.HARGA_BELUM_LUNAS);
    if (o.status !== "menunggu_pembelian") throw new Error(ERR.STATUS_TIDAK_IZIN);
    if (o.danaDitahan <= 0) throw new Error(ERR.DANA_BELUM_DITAHAN);
    o.kunciAksi.add(kunci);
    o.status = "sedang_membeli";
    o.notifikasi.push(`Pembelian dimulai untuk ${o.orderId}.`);
    return "membeli";
  });
}

export async function tandaiMenungguSerahTerima(i: {
  orderId: string;
  idempotencyKey: string;
}): Promise<"menunggu" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    const kunci = `serah:${i.idempotencyKey}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    if (o.status !== "sedang_membeli") throw new Error(ERR.STATUS_TIDAK_IZIN);
    o.kunciAksi.add(kunci);
    o.status = "menunggu_serah_terima";
    return "menunggu";
  });
}

/**
 * Serah terima dua pihak → `selesai`. Satu konfirmasi saja TIDAK mencairkan dana.
 * Resi manual + auto-confirm masih diblokir E4, jadi ditolak di sandbox.
 */
export async function selesaikanSerahTerima(i: {
  orderId: string;
  idempotencyKey: string;
  konfirmasiPemesan: boolean;
  konfirmasiJastiper: boolean;
  resiManual?: boolean;
}): Promise<"selesai" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    const kunci = `selesai:${i.idempotencyKey}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    if (o.status !== "menunggu_serah_terima") throw new Error(ERR.STATUS_TIDAK_IZIN);
    if (i.resiManual) throw new Error(`ERR_RESI_MANUAL ${PENANDA_SANDBOX} — E4 (auto-confirm belum diputus)`);
    if (!i.konfirmasiPemesan || !i.konfirmasiJastiper) throw new Error("Konfirmasi dua pihak wajib.");
    o.kunciAksi.add(kunci);
    o.status = "selesai";
    o.notifikasi.push(`Serah terima selesai untuk ${o.orderId}.`);
    return "selesai";
  });
}

/** Buka sengketa → payout DIBEKUKAN (PRD §7.2). Foto bukti wajib. */
export async function bukaSengketa(i: {
  orderId: string;
  idempotencyKey: string;
  fotoBukti: boolean;
}): Promise<"ditahan" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    if (!i.fotoBukti) throw new Error(ERR.FOTO_SENGKETA_WAJIB);
    if (o.payoutStatus === "dicairkan") throw new Error(ERR.SUDAH_DICAIRKAN);
    if (o.sengketa.aktif || o.sengketa.putusan) return "sudah";
    o.sengketa = {
      aktif: true,
      idempotencyKey: i.idempotencyKey,
      putusan: null,
      putusOleh: null,
      alasan: null,
    };
    o.payoutStatus = "ditahan";
    o.notifikasi.push(`Sengketa ${o.orderId} dibuka; pencairan dibekukan.`);
    return "ditahan";
  });
}

/** Putusan Admin Sengketa: sekali per sengketa, alasan wajib, tidak boleh memutus pesanan sendiri. */
export async function putusSengketa(i: {
  orderId: string;
  adminId: string;
  putusan: "sah" | "batal";
  pihakBersalah: string;
  alasan: string;
  fotoBukti: boolean;
  idempotencyKey: string;
}): Promise<"sah" | "batal" | "sudah"> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    const kunci = `putus:${i.idempotencyKey}`;
    if (o.kunciAksi.has(kunci)) return "sudah";
    if (o.sengketa.putusan !== null) return "sudah";
    if (!o.sengketa.aktif) throw new Error(ERR.SENGKETA_TIDAK_AKTIF);
    if (!i.fotoBukti) throw new Error(ERR.FOTO_SENGKETA_WAJIB);
    if (i.adminId === o.jastiperId || i.adminId === o.pemesanId) throw new Error(ERR.ADMIN_TERLIBAT);
    if (!i.alasan.trim() || !i.pihakBersalah.trim()) throw new Error(ERR.ALASAN_WAJIB);

    o.kunciAksi.add(kunci);
    o.sengketa.putusan = i.putusan;
    o.sengketa.putusOleh = i.adminId;
    o.sengketa.alasan = i.alasan.trim();
    o.sengketa.aktif = false;
    o.payoutStatus = "belum";
    if (i.putusan === "sah") {
      o.status = "selesai";
    } else {
      refundAtomik(
        o,
        `putus-${i.idempotencyKey}`,
        `sengketa batal: ${i.alasan.trim()} (pihak bersalah: ${i.pihakBersalah.trim()})`,
        "batal_sengketa",
        [...STATUS_SEBELUM_BELI, "sedang_membeli", "menunggu_serah_terima", "bukti_terlambat", "selesai"],
      );
    }
    o.notifikasi.push(`Putusan sengketa ${o.orderId}: ${i.putusan} oleh ${i.adminId}.`);
    return i.putusan;
  });
}

function hasilPayout(o: OrderJastip): {
  orderId: string;
  nominal: number;
  biayaTransfer: number;
  diterima: number;
  penanda: string;
} {
  const biayaTransfer = KONSTANTA_JASTIP_SANDBOX.biayaTransfer;
  return {
    orderId: o.orderId,
    nominal: o.payoutNominal,
    biayaTransfer,
    diterima: o.payoutNominal - biayaTransfer,
    penanda: PENANDA_SANDBOX,
  };
}

/** Satu payout per order_id, hanya setelah selesai & tidak ada hold sengketa. */
export async function ajukanPencairan(i: {
  orderId: string;
  rekening: string;
  idempotencyKey: string;
}): Promise<
  | { hasil: "dicairkan"; nominal: number; biayaTransfer: number; diterima: number; penanda: string }
  | { hasil: "sudah"; nominal: number; biayaTransfer: number; diterima: number; penanda: string }
> {
  return denganKunci(i.orderId, async () => {
    const o = wajibOrder(i.orderId);
    if (o.payoutIdempotencyKey) {
      if (o.payoutIdempotencyKey !== i.idempotencyKey) throw new Error(ERR.PAYOUT_GANDA);
      return { hasil: "sudah" as const, ...hasilPayout(o) };
    }
    if (o.status !== "selesai") throw new Error(ERR.STATUS_TIDAK_IZIN);
    if (o.sengketa.aktif || o.payoutStatus === "ditahan") throw new Error(ERR.PAYOUT_DITAHAN);
    if (!i.rekening.trim()) throw new Error(ERR.REKENING_WAJIB);
    const nominal = o.danaDitahan;
    if (nominal <= 0) throw new Error(ERR.DANA_TIDAK_ADA);

    o.payoutIdempotencyKey = i.idempotencyKey;
    o.payoutNominal = nominal;
    o.payoutStatus = "dicairkan";
    o.danaDitahan = 0;
    tulisLedger(o, "dicairkan", nominal, `payout:${i.idempotencyKey}`, null);
    o.notifikasi.push(`Pencairan Dana Jastip diajukan ke rekening ${i.rekening}.`);
    return { hasil: "dicairkan" as const, ...hasilPayout(o) };
  });
}

/** Assertion siap pakai untuk AC-05 / RC: masuk − keluar = dana ditahan. */
export function ringkasanDanaJastip(orderId: string): {
  orderId: string;
  status: StatusOrderJastip;
  payoutStatus: StatusPayout;
  sumberDana: "jastip_fund";
  totalMasuk: number;
  totalDikembalikan: number;
  totalDicairkan: number;
  danaDitahan: number;
  selisih: number;
  jumlahLedger: number;
  notifikasi: string[];
  penanda: string;
} | null {
  const o = gudangOrder.get(orderId);
  if (!o) return null;
  const totalMasuk = o.ledger.filter((x) => x.jenis === "masuk").reduce((a, x) => a + x.nominal, 0);
  const totalDikembalikan = o.ledger.filter((x) => x.jenis === "dikembalikan").reduce((a, x) => a + x.nominal, 0);
  const totalDicairkan = o.ledger.filter((x) => x.jenis === "dicairkan").reduce((a, x) => a + x.nominal, 0);
  return {
    orderId,
    status: o.status,
    payoutStatus: o.payoutStatus,
    sumberDana: "jastip_fund",
    totalMasuk,
    totalDikembalikan,
    totalDicairkan,
    danaDitahan: o.danaDitahan,
    selisih: totalMasuk - totalDikembalikan - totalDicairkan - o.danaDitahan,
    jumlahLedger: o.ledger.length,
    notifikasi: [...o.notifikasi],
    penanda: PENANDA_SANDBOX,
  };
}
