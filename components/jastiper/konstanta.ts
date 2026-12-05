/**
 * Prototipe Jastiper — konstanta & penanda blocker.
 *
 * Setiap angka yang BELUM diputus Tara disimpan di sini dengan penanda
 * BUTUH KEPUTUSAN TARA. Komponen dilarang menulis angka final sendiri.
 * Gate produksi menolak live selama penanda ini masih ada (PRD §9, §11).
 */
import type { PenawaranJastip, RincianBiaya, StatusJastip } from "./types";

export const BUTUH_KEPUTUSAN_TARA = "BUTUH KEPUTUSAN TARA";

export type AngkaTBD = { nilai: number | null; keterangan: string };

export const KONSTANTA: Record<string, AngkaTBD> = {
  JASA_JASTIPER: { nilai: null, keterangan: "Aturan / besaran jasa Jastiper" },
  BIAYA_LAYANAN: { nilai: null, keterangan: "Biaya Layanan platform" },
  BIAYA_TRANSFER: { nilai: null, keterangan: "Biaya Transfer Keluar pencairan" },
  PPN: { nilai: null, keterangan: "PPN bila KONGSI_PKP = true" },
  BIAYA_PEMBAYARAN: { nilai: null, keterangan: "Biaya pembayaran DOKU + gross-up PPN" },
  KUOTA_MAKS: { nilai: null, keterangan: "Kuota maks per penawaran & pesanan aktif per user" },
  REPUTASI_MIN: { nilai: null, keterangan: "Syarat & ambang reputasi Jastiper" },
  TENGGAT_BAYAR_JAM: { nilai: null, keterangan: "Tenggat bayar Dana Jastip sejak diterima" },
  TENGGAT_BUKTI_JAM: { nilai: null, keterangan: "Tenggat unggah Bukti Beli sejak sedang_membeli" },
  HARI_KONFIRMASI_RESI: { nilai: null, keterangan: "Auto-confirm resi manual tanpa komplain" },
  HARI_ESCALASI: { nilai: null, keterangan: "Eskalasi sengketa ke Ketua" },
  RETENSI_FOTO_HARI: { nilai: null, keterangan: "Retensi & penghapusan foto bukti (UU PDP)" },
};

const rupiah = new Intl.NumberFormat("id-ID");

/** Format Dana Jastip. Sengaja tidak memakai formatter alur lain — dana Jastip berdiri sendiri. */
export function formatDana(n: number): string {
  return `Rp ${rupiah.format(Math.round(n))}`;
}

export function tampilNilai(a: AngkaTBD, satuan = ""): string {
  if (a.nilai == null) return BUTUH_KEPUTUSAN_TARA;
  return satuan ? `${a.nilai} ${satuan}` : String(a.nilai);
}

export function hitungEstimasi(r: RincianBiaya): number {
  return (
    r.hargaBarang +
    (r.jasaJastiper ?? 0) +
    (r.biayaLayanan ?? 0) +
    (r.ongkir ?? 0) +
    (r.biayaPembayaran ?? 0)
  );
}

export function adaYangTBD(r: RincianBiaya): boolean {
  return [r.jasaJastiper, r.biayaLayanan, r.ongkir, r.biayaPembayaran].some(
    (v) => v == null,
  );
}

export type ToneStatus = "gold" | "sage" | "live" | "indigo";

export const STATUS: Record<StatusJastip, { label: string; tone: ToneStatus }> = {
  draft: { label: "Draft", tone: "indigo" },
  menunggu_penawaran: { label: "Menunggu penawaran", tone: "gold" },
  menunggu_penerimaan: { label: "Menunggu jawaban", tone: "gold" },
  menunggu_pembayaran: { label: "Menunggu Dana Jastip", tone: "gold" },
  menunggu_pembelian: { label: "Siap dibeli", tone: "live" },
  sedang_membeli: { label: "Sedang dibeli", tone: "live" },
  menunggu_persetujuan_harga: { label: "Menunggu persetujuan harga", tone: "live" },
  bukti_terlambat: { label: "Bukti terlambat", tone: "live" },
  menunggu_serah_terima: { label: "Menunggu serah terima", tone: "gold" },
  sengketa: { label: "Sengketa — dana dibekukan", tone: "live" },
  selesai: { label: "Selesai", tone: "sage" },
  batal_refund: { label: "Batal · Dana Jastip kembali", tone: "indigo" },
  batal_sengketa: { label: "Batal · putusan sengketa", tone: "indigo" },
};

export const URUTAN_STATUS: StatusJastip[] = [
  "menunggu_penerimaan",
  "menunggu_pembayaran",
  "menunggu_pembelian",
  "sedang_membeli",
  "menunggu_serah_terima",
  "selesai",
];

export const CATATAN_BLOCKER = [
  KONSTANTA.JASA_JASTIPER.keterangan,
  KONSTANTA.BIAYA_LAYANAN.keterangan,
  KONSTANTA.BIAYA_PEMBAYARAN.keterangan,
  KONSTANTA.TENGGAT_BUKTI_JAM.keterangan,
  KONSTANTA.HARI_KONFIRMASI_RESI.keterangan,
];

/** Contoh data prototipe. Harga barang = snapshot penawaran, bukan angka platform. */
export const CONTOH_PENAWARAN: PenawaranJastip[] = [
  {
    id: "JT-1042",
    jalur: "open",
    judul: "Rendang vakum khas Bukittinggi",
    barang: "Rendang sapi 1 kg, kemasan vakum",
    event: "Pasar Raya Bukittinggi",
    lokasi: "Bukittinggi, Sumatera Barat",
    jastiper: "Nur A. · 28 titipan selesai",
    fotoEmoji: "🥘",
    kuota: 12,
    terisi: 7,
    tenggatSlot: "2026-12-03T23:59:00+07:00",
    tenggatEvent: "2026-12-08T23:59:00+07:00",
    rincian: {
      hargaBarang: 185000,
      jasaJastiper: null,
      biayaLayanan: null,
      ongkir: null,
      biayaPembayaran: null,
    },
    versi: 1,
    status: "menunggu_pembelian",
    catatan: "Foto contoh barang diambil di lokasi event. Titipan dikirim setelah serah terima selesai.",
  },
  {
    id: "JT-1043",
    jalur: "open",
    judul: "Kopi Arabika Gayo, roasting hari itu",
    barang: "Kopi bubuk 250 g, roast on demand",
    event: "Festival Kopi Takengon",
    lokasi: "Takengon, Aceh Tengah",
    jastiper: "Rendi P. · 41 titipan selesai",
    fotoEmoji: "☕",
    kuota: 20,
    terisi: 14,
    tenggatSlot: "2026-12-01T18:00:00+07:00",
    tenggatEvent: "2026-12-06T23:59:00+07:00",
    rincian: {
      hargaBarang: 92000,
      jasaJastiper: null,
      biayaLayanan: null,
      ongkir: null,
      biayaPembayaran: null,
    },
    versi: 2,
    status: "sedang_membeli",
    catatan: "Penawaran diperbarui Jastiper. Snapshot versi 2 menggantikan versi 1.",
  },
  {
    id: "JT-1044",
    jalur: "minta",
    judul: "Kain tenun ikat motif khas",
    barang: "Kain tenun 2 m, motif diminta pemesan",
    event: "Pekan Tenun Sumba",
    lokasi: "Waingapu, Sumba Timur",
    jastiper: "Belum ditunjuk",
    fotoEmoji: "🧵",
    kuota: 1,
    terisi: 0,
    tenggatSlot: "2026-12-10T23:59:00+07:00",
    tenggatEvent: "2026-12-14T23:59:00+07:00",
    rincian: {
      hargaBarang: 340000,
      jasaJastiper: null,
      biayaLayanan: null,
      ongkir: null,
      biayaPembayaran: null,
    },
    versi: 1,
    status: "menunggu_penawaran",
    catatan: "Draft Minta Titip dari pemesan.Menunggu satu penawaran sederhana dari Jastiper.",
  },
];
