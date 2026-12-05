// Aturan Jastiper MVP — PROTOTIPE/SANDBOX.
// Semua angka yang BELUM diputus Tara memakai penanda <TBD>. Gate produksi menolak jalan
// sebelum KEPUTUSAN-BISNIS.md ditandatangani. Lihat docs/product/JASTIPER-PRD.md §9.
// File ini murni (tanpa DB / server-only) supaya bisa diuji tanpa koneksi database.

export const TBD = "<TBD>" as const;
export type Tbd = typeof TBD;
export type Diputus<T> = T | Tbd;

/**
 * Blocker B1–B6, C1–C6, D1–D8, E1–E7. Kunci = ID di docs/product/KEPUTUSAN-BISNIS.md.
 * D1 (Biaya Layanan Rp4.000) dan D5 (transfer pencairan Rp2.500) SUDAH diputus Tara 5 Des 2026;
 * sisanya JANGAN diisi tanpa tanda tangan Tara.
 */
export const ATURAN: Readonly<Record<string, Diputus<number>>> = {
  B1: TBD, // kuota maks per penawaran
  B2: TBD, // pesanan aktif per pemesan
  B3: TBD, // pesanan aktif per Jastiper
  B4: TBD, // nilai maks Dana Jastip per pesanan
  B5: TBD, // slot per pemesan per penawaran
  B6: TBD, // batas agregasi Minta Titip per event
  C2: TBD, // rating rata-rata minimum Jastiper
  C3: TBD, // minimum pesanan selesai sebelum buka Open Jastip
  C4: TBD, // ambang pembatalan / bukti terlambat
  C6: TBD, // lama sanksi (hari)
  D1: 4_000, // Biaya Layanan platform — Tara, 5 Des 2026 (pola e-voucher)
  D2: TBD, // batas margin / jasa Jastiper
  D5: 2_500, // biaya transfer pencairan — Tara, 5 Des 2026
  E1: TBD, // tenggat bayar setelah penawaran diterima (menit)
  E2: TBD, // tenggat bukti sejak sedang_membeli (jam)
  E3: TBD, // pengingat sebelum tenggat bukti (jam)
  E4: TBD, // auto-confirm resi manual (hari)
  E5: TBD, // eskalasi sengketa ke Ketua (hari)
  E6: TBD, // retensi foto bukti (hari)
  E7: TBD, // tenggat pengajuan pencairan (hari)
};

export const BLOKIR: Readonly<Record<string, string>> = {
  B1: "Kuota maks per penawaran",
  B2: "Maks pesanan aktif per pemesan",
  B3: "Maks pesanan aktif per Jastiper",
  B4: "Nilai maks Dana Jastip per pesanan",
  B5: "Slot per pemesan per penawaran",
  C1: "Syarat menjadi Jastiper",
  C2: "Rating minimum Jastiper",
  C3: "Minimum pesanan selesai",
  C4: "Ambang pembatalan / bukti terlambat",
  C5: "KYC ringan Jastiper",
  C6: "Lama sanksi",
  D1: "Biaya Layanan platform",
  D2: "Batas margin Jastiper",
  D3: "Biaya pembayaran Jastip",
  D4: "PPN Jastip",
  D5: "Biaya transfer pencairan",
  D6: "Ongkir & kurir saat sengketa",
  D7: "Nasib selisih harga turun",
  D8: "Bunga dana ditahan",
  E1: "Tenggat bayar",
  E2: "Tenggat bukti",
  E3: "Pengingat tenggat bukti",
  E4: "Auto-confirm resi",
  E5: "Eskalasi sengketa",
  E6: "Retensi foto",
  E7: "Tenggat pencairan",
  F1: "Penanggung ongkir sengketa",
  F2: "Batal setelah bukti",
  F3: "Foto wajib sengketa",
  F4: "Sanksi beli sebelum persetujuan harga",
  G1: "Provider pembayaran",
  G2: "Provider kurir",
  G3: "Legal UU PDP",
  G4: "Aturan event & barang terlarang",
  G5: "Penanda tangan gate",
};

/** Ambil angka keputusan. Melempar bila masih <TBD> — dipakai oleh gate produksi, bukan sandbox. */
export function angka(kode: string): number {
  const v = ATURAN[kode];
  if (v === TBD || typeof v !== "number") {
    throw new Error(`${kode} — ${BLOKIR[kode] ?? "keputusan"} belum diputus Tara (<TBD>).`);
  }
  return v;
}

export function sudahDiputus(kode: string): boolean {
  const v = ATURAN[kode];
  return typeof v === "number";
}

/** Gate keras: produksi dilarang jalan sampai Tara menandatangani KEPUTUSAN-BISNIS.md. */
export function gateDitandatangani(): boolean {
  return process.env.JASTIPER_GATE_DITANDATANGANI === "true";
}

export function modeSandbox(): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return process.env.JASTIPER_MODE_SANDBOX !== "false";
}

/** Pembayaran tiruan Jastiper tidak boleh dipakai pada server produksi. */
export function pastikanDriverJastipNyata(nama: "doku" | "tiruan"): void {
  if (process.env.NODE_ENV === "production" && nama !== "doku") {
    throw new Error("Pembayaran tiruan Jastiper tidak tersedia di produksi.");
  }
}

/**
 * Pengaman rilis uang nyata: jangan buka Checkout produksi hanya dengan mengubah
 * env. Jalur refund Checkout dan pencairan bank masih belum memiliki verifikasi
 * penyedia; guard ini dilepas hanya bersama implementasi dan uji end-to-end keduanya.
 */
export function pastikanAlurKeluarUangNyataSiap(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Checkout Jastiper uang nyata belum siap: refund DOKU dan pencairan bank belum terverifikasi.");
  }
}

export function pastikanBolehJalan(): void {
  if (process.env.NODE_ENV === "production" && !gateDitandatangani()) {
    throw new Error("Gate produksi Jastiper belum ditandatangani Tara. Hanya sandbox yang diizinkan.");
  }
}

/** Diperiksa saat angka final dipakai di produksi; di sandbox <TBD> boleh lewat dengan penanda. */
export function angkaUntukJalan(kode: string): number {
  if (modeSandbox()) return 0;
  pastikanBolehJalan();
  return angka(kode);
}

// ============================================================
// State machine pesanan (PRD §5–§7)
// ============================================================

export const STATUS = {
  menunggu_pembayaran: "menunggu_pembayaran",
  menunggu_pembelian: "menunggu_pembelian",
  menunggu_persetujuan_harga: "menunggu_persetujuan_harga",
  sedang_membeli: "sedang_membeli",
  bukti_terlambat: "bukti_terlambat",
  menunggu_serah_terima: "menunggu_serah_terima",
  sengketa: "sengketa",
  selesai: "selesai",
  batal_refund: "batal_refund",
  batal_sengketa: "batal_sengketa",
} as const;
export type StatusOrder = (typeof STATUS)[keyof typeof STATUS];

export type Pelaku = "pemesan" | "jastiper" | "sistem" | "admin";

/** Peta transisi: dari → pelaku → status yang dibolehkan. Daftar putih, bukan daftar hitam. */
export const TRANSISI: Readonly<Record<StatusOrder, Partial<Record<Pelaku, readonly StatusOrder[]>>>> = {
  menunggu_pembayaran: {
    sistem: [STATUS.menunggu_pembelian, STATUS.batal_refund],
    pemesan: [STATUS.batal_refund],
    admin: [STATUS.batal_refund],
  },
  menunggu_pembelian: {
    jastiper: [STATUS.sedang_membeli, STATUS.menunggu_persetujuan_harga],
    pemesan: [STATUS.batal_refund],
    sistem: [STATUS.batal_refund],
    admin: [STATUS.batal_refund],
  },
  menunggu_persetujuan_harga: {
    pemesan: [STATUS.menunggu_pembelian, STATUS.batal_refund],
    sistem: [STATUS.batal_refund],
    admin: [STATUS.batal_refund],
  },
  sedang_membeli: {
    jastiper: [STATUS.menunggu_serah_terima],
    sistem: [STATUS.bukti_terlambat, STATUS.sengketa],
    pemesan: [STATUS.sengketa],
    admin: [STATUS.sengketa],
  },
  bukti_terlambat: {
    admin: [STATUS.menunggu_serah_terima, STATUS.batal_refund],
    sistem: [STATUS.batal_refund],
  },
  menunggu_serah_terima: {
    pemesan: [STATUS.selesai, STATUS.sengketa],
    jastiper: [STATUS.selesai, STATUS.sengketa],
    sistem: [STATUS.selesai], // auto-confirm resi manual
    admin: [STATUS.sengketa],
  },
  sengketa: {
    admin: [STATUS.menunggu_serah_terima, STATUS.selesai, STATUS.batal_sengketa],
  },
  // Sengketa masih bisa dibuka setelah selesai selama payout belum cair (RC-06).
  selesai: {
    pemesan: [STATUS.sengketa],
    jastiper: [STATUS.sengketa],
    admin: [STATUS.sengketa],
  },
  batal_refund: {},
  batal_sengketa: {},
};

export function bolehTransisi(dari: string, ke: string, pelaku: Pelaku): boolean {
  const peta = TRANSISI[dari as StatusOrder];
  if (!peta) return false;
  return (peta[pelaku] ?? []).includes(ke as StatusOrder);
}

/** Refund satu tindakan hanya untuk status sebelum barang dibeli. */
export function statusBisaRefund(s: string): boolean {
  return s === STATUS.menunggu_pembayaran || s === STATUS.menunggu_pembelian || s === STATUS.menunggu_persetujuan_harga;
}

export const JENIS_LEDGER = {
  masuk: "masuk",
  ditahan: "ditahan",
  tambahan: "tambahan",
  dikembalikan: "dikembalikan",
  dikurangi: "dikurangi", // harga turun: selisih kembali ke Dana Jastip pemesan
  dicairkan: "dicairkan", // bagian mitra yang benar-benar menjadi haknya (setelah biaya transfer)
  biaya_layanan: "biaya_layanan", // Biaya Layanan (+PPN) = hak Kongsi, bukan hak mitra
  biaya_transfer: "biaya_transfer", // D5 ditanggung mitra; dicatat sebagai biaya, bukan pencairan mitra
} as const;
export type JenisLedger = (typeof JENIS_LEDGER)[keyof typeof JENIS_LEDGER];

export const TUJUAN_BAYAR = { dana: "dana", tambahan: "tambahan" } as const;
export type TujuanBayar = (typeof TUJUAN_BAYAR)[keyof typeof TUJUAN_BAYAR];

/** Kunci idempotensi gabungan — unik per (order, jenis, kunci) di DB. */
export function kunciIdem(orderId: string, kind: string, kunci: string): string {
  return `${orderId}:${kind}:${kunci}`;
}

export function validIdem(kunci: unknown): string {
  const s = String(kunci ?? "").trim();
  if (!s || s.length > 100) throw new Error("Idempotency key wajib diisi (maks 100 karakter).");
  return s;
}

export function rupiah(n: number): string {
  return `Rp ${n.toLocaleString("id-ID")}`;
}
