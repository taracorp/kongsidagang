// Kalkulator Biaya Jastip (PRD §4.3). Murni — bisa diuji tanpa DB.
// Semua nominal rupiah, bilangan bulat, dihitung server.
//
// Keputusan Tara 5 Des 2026:
// - D1: Biaya Layanan Rp4.000 per pesanan (pola e-voucher), + PPN bila KONGSI_PKP=true.
// - D3/D4: biaya pembayaran DOKU ditanggung pemesan dan dihitung SAAT PEMBAYARAN menurut metode
//   yang dipilih (lib/payment/biaya.ts). Penawaran mitra TIDAK boleh mengisi biaya_pembayaran.
// - D5: biaya transfer pencairan Rp2.500 (dipakai di pencairan.ts).

import { angka, modeSandbox, rupiah } from "./aturan";
import { platformFee } from "@/lib/payment/biaya";

export type MasukanBiaya = {
  harga_barang: number;
  jasa_jastiper?: number;
  ongkir?: number;
};

export type RincianBiaya = {
  harga_barang: number;
  jasa_jastiper: number;
  biaya_layanan: number;
  ongkir: number;
  /** Selalu 0 di snapshot penawaran; biaya DOKU dihitung saat pemesan memilih metode. */
  biaya_pembayaran: number;
  total: number;
  sandbox: boolean;
  catatan: string[];
};

function bulat(n: unknown, nama: string): number {
  const v = Number(n);
  if (!Number.isSafeInteger(v) || v < 0 || v > 2_147_483_647) throw new Error(`${nama} wajib bilangan bulat rupiah ≥ 0 dalam batas sistem.`);
  return v;
}

/** PPN Biaya Layanan hanya bila Kongsi sudah PKP (env KONGSI_PKP=true). */
export function pkpAktif(): boolean {
  return process.env.KONGSI_PKP === "true";
}

/**
 * Hitung rincian biaya penawaran. Melempar bila harga barang ≤ 0 atau total ≤ 0 (AC-03).
 * Tidak menerima biaya pembayaran dari klien: biaya DOKU = urusan checkout, bukan syarat dagang mitra.
 * Tidak memakai Saldo / Dompet / Isi Saldo — Dana Jastip dibayar dengan uang.
 */
export function hitungBiaya(m: MasukanBiaya): RincianBiaya {
  const sandbox = modeSandbox();
  const catatan: string[] = [];
  const harga_barang = bulat(m.harga_barang, "Harga barang");
  // Mitra menentukan harga barang; nilai 0/negatif bukan barang dagangan. Jangan biarkan
  // Biaya Layanan (D1) yang selalu > 0 membuat total lolos padahal harga barang kosong.
  if (harga_barang <= 0) throw new Error("Harga barang wajib lebih dari 0.");
  const jasa_jastiper = bulat(m.jasa_jastiper ?? 0, "Jasa Jastiper");
  const ongkir = bulat(m.ongkir ?? 0, "Ongkir");

  const fee = platformFee(pkpAktif());
  const biaya_layanan = angka("D1") + fee.ppn;
  if (fee.ppn > 0) catatan.push(`Biaya Layanan termasuk PPN ${rupiah(fee.ppn)} (KONGSI_PKP=true).`);

  // Biaya pembayaran DOKU tidak boleh datang dari mitra; dihitung saat pemesan memilih metode.
  const biaya_pembayaran = 0;
  catatan.push("Biaya pembayaran dihitung saat memilih metode (QRIS/VA), bukan dari penawaran.");

  const total = harga_barang + jasa_jastiper + biaya_layanan + ongkir + biaya_pembayaran;
  if (total <= 0 || !Number.isSafeInteger(total) || total > 2_147_483_647) {
    throw new Error("Total Dana Jastip harus lebih dari 0 dan dalam batas angka sistem.");
  }

  return { harga_barang, jasa_jastiper, biaya_layanan, ongkir, biaya_pembayaran, total, sandbox, catatan };
}

/** Ringkasan satu baris untuk notifikasi / snapshot penawaran. */
export function ringkasBiaya(r: RincianBiaya): string {
  return [
    `Barang ${rupiah(r.harga_barang)}`,
    `Jasa Jastiper ${rupiah(r.jasa_jastiper)}`,
    `Biaya Layanan ${rupiah(r.biaya_layanan)}`,
    r.ongkir ? `Ongkir ${rupiah(r.ongkir)}` : null,
    r.biaya_pembayaran ? `Biaya pembayaran ${rupiah(r.biaya_pembayaran)}` : null,
  ]
    .filter(Boolean)
    .join(" · ") + ` = ${rupiah(r.total)}`;
}

/** Selisih harga naik/turun. Positif = bayar tambahan; negatif = kembali ke Dana Jastip (D7). */
export function selisihHarga(totalLama: number, totalBaru: number): number {
  const lama = bulat(totalLama, "Total lama");
  const baru = bulat(totalBaru, "Total baru");
  return baru - lama;
}
