/**
 * Tipe data prototipe Jastiper.
 * TIDAK menyentuh model Prisma / tabel divisi lain — ini hanya kontrak UI sandbox.
 */

export type JalurJastip = "open" | "minta";

export type StatusJastip =
  | "draft"
  | "menunggu_penawaran"
  | "menunggu_penerimaan"
  | "menunggu_pembayaran"
  | "menunggu_pembelian"
  | "sedang_membeli"
  | "menunggu_persetujuan_harga"
  | "bukti_terlambat"
  | "menunggu_serah_terima"
  | "sengketa"
  | "selesai"
  | "batal_refund"
  | "batal_sengketa";

/** null = angka platform yang belum diputus Tara (blocker). */
export type RincianBiaya = {
  hargaBarang: number;
  jasaJastiper: number | null;
  biayaLayanan: number | null;
  ongkir: number | null;
  biayaPembayaran: number | null;
};

export type PenawaranJastip = {
  id: string;
  jalur: JalurJastip;
  judul: string;
  barang: string;
  event: string;
  /** Maksimal kota/provinsi. Lat/long presisi dilarang oleh PRD §6. */
  lokasi: string;
  jastiper: string;
  fotoEmoji: string;
  kuota: number;
  terisi: number;
  tenggatSlot: string;
  tenggatEvent: string;
  rincian: RincianBiaya;
  versi: number;
  status: StatusJastip;
  catatan?: string;
};

export type RiwayatItem = {
  label: string;
  waktu: string;
  keterangan?: string;
  tone: "netral" | "aktif" | "selesai" | "bahaya";
};

export type MetodeSerah = "dua_pihak" | "resi_manual";
