// Kode serah terima dua pihak — murni (tanpa DB/server-only) supaya bisa diuji tanpa koneksi.
//
// Prinsip:
//   1. Kode TIDAK disimpan plaintext. Kolom `jastip_handovers.kode` menyimpan hash scrypt
//      berformat `scrypt$<salt-hex>$<hash-hex>`. Kode lama yang masih plaintext hanya
//      dibaca sekali untuk kompatibilitas, lalu langsung di-upgrade menjadi hash.
//   2. Kode baru wajib 6–32 karakter, huruf + angka. Ini menutup kode sepele seperti
//      "1234" tanpa mengubah data lama.
//   3. Tebakan online dibatasi 5 kali salah per serah terima; kunci 10 menit. Peta
//      percobaan hidup di proses server (deploy pm2 satu proses, lihat AGENTS.md).
//      Kunci ini bukan pengganti kode kuat — hanya pengerem tebak kasar.

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const KODE_SERAH_MIN = 6;
export const KODE_SERAH_MAKS = 32;
export const KODE_SERAH_INPUT_MAKS = 64;
export const BATAS_SALAH_KODE = 5;
export const JEDA_KUNCI_KODE_MS = 10 * 60_000;

const AWALAN_HASH = "scrypt$";
const PANJANG_HASH = 32;

/** Normalisasi kode: buang spasi, huruf besar. Kode lama & baru melewati jalur yang sama. */
export function normalisasiKodeSerah(kodeRaw: unknown): string {
  return String(kodeRaw ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

/** Validasi kode BARU saat Jastiper menyiapkan serah terima. */
export function validasiKodeSerahBaru(kodeRaw: unknown): string {
  const kode = normalisasiKodeSerah(kodeRaw);
  if (kode.length < KODE_SERAH_MIN || kode.length > KODE_SERAH_MAKS
    || !/^[A-Z0-9]+$/.test(kode) || !/[A-Z]/.test(kode) || !/[0-9]/.test(kode)) {
    throw new Error("Kode serah terima 6–32 karakter dan harus memuat huruf serta angka.");
  }
  return kode;
}

/** Validasi kode saat konfirmasi. Tidak membatasi bentuk supaya kode lama tetap bisa dipakai. */
export function kodeSerahUntukKonfirmasi(kodeRaw: unknown): string {
  const kode = normalisasiKodeSerah(kodeRaw);
  if (!kode) throw new Error("Kode serah terima wajib diisi.");
  if (kode.length > KODE_SERAH_INPUT_MAKS) throw new Error("Kode serah terima terlalu panjang.");
  return kode;
}

export function hashKodeSerah(kode: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(kode, salt, PANJANG_HASH);
  return `${AWALAN_HASH}${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function apakahHashKodeSerah(tersimpan: string | null | undefined): boolean {
  return typeof tersimpan === "string" && tersimpan.startsWith(AWALAN_HASH);
}

/** Perbandingan constant-time terhadap hash tersimpan. */
export function cocokKodeHash(kode: string, hashTersimpan: string): boolean {
  const bagian = String(hashTersimpan).split("$");
  if (bagian.length !== 3 || `${bagian[0]}$` !== AWALAN_HASH) return false;
  const saltHex = bagian[1] ?? "";
  const harapanHex = bagian[2] ?? "";
  if (!saltHex || harapanHex.length !== PANJANG_HASH * 2) return false;
  const salt = Buffer.from(saltHex, "hex");
  const harapan = Buffer.from(harapanHex, "hex");
  if (salt.length === 0 || harapan.length !== PANJANG_HASH) return false;
  const hitung = scryptSync(kode, salt, PANJANG_HASH);
  return timingSafeEqual(hitung, harapan);
}

/** Data lama: kolom kode masih plaintext. Hanya dipakai untuk upgrade sekali pakai. */
export function cocokKodeLama(kode: string, lama: string | null | undefined): boolean {
  const lamaNormal = normalisasiKodeSerah(lama);
  if (!lamaNormal) return false;
  const a = Buffer.from(kode);
  const b = Buffer.from(lamaNormal);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Menerima hash baru maupun plaintext lama (untuk transisi data). */
export function cocokKodeTersimpan(kode: string, tersimpan: string | null | undefined): boolean {
  if (!tersimpan) return false;
  return apakahHashKodeSerah(tersimpan)
    ? cocokKodeHash(kode, tersimpan)
    : cocokKodeLama(kode, tersimpan);
}

type CatatanSalah = { gagal: number; sampai: number };

const percobaanKode = new Map<string, CatatanSalah>();

/** Sisa waktu kunci (ms); 0 = tidak terkunci. Entri kedaluwarsa dibersihkan saat dibaca. */
export function sisaKunciKodeSerah(id: string, sekarang = Date.now()): number {
  const catatan = percobaanKode.get(id);
  if (!catatan) return 0;
  if (catatan.sampai === 0) return 0;
  if (catatan.sampai > sekarang) return catatan.sampai - sekarang;
  percobaanKode.delete(id);
  return 0;
}

/** Catat satu tebakan salah. Kunci setelah BATAS_SALAH_KODE percobaan. */
export function catatSalahKodeSerah(id: string, sekarang = Date.now()): { gagal: number; terkunci: boolean } {
  sisaKunciKodeSerah(id, sekarang); // bersihkan entri yang kuncinya sudah kedaluwarsa
  const lama = percobaanKode.get(id);
  const gagal = (lama?.gagal ?? 0) + 1;
  const terkunci = gagal >= BATAS_SALAH_KODE;
  percobaanKode.set(id, {
    gagal,
    sampai: terkunci ? sekarang + JEDA_KUNCI_KODE_MS : 0,
  });
  return { gagal, terkunci };
}

export function catatBenarKodeSerah(id: string): void {
  percobaanKode.delete(id);
}

/** Hanya untuk uji — mengosongkan peta percobaan antar skenario. */
export function resetPercobaanKodeSerah(): void {
  percobaanKode.clear();
}
