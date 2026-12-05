import "server-only";
import { hapusFotoPrivat, prosesDanSimpanBukti, prosesDanSimpanFoto } from "@/lib/storage/jastip-privat";
import { simpanBukti } from "./bukti";
import { bukaSengketa } from "./sengketa";
import { inputResi } from "./serah";
import type { JastipDisputeRow, JastipHandoverRow, JastipProofRow } from "./db";

/**
 * Simpan foto privat dari BERKAS ASLI: proses + simpan file privat dulu, lalu catat DB.
 * Bila transaksi DB gagal (atau unggahan ternyata duplikat), berkas yang baru ditulis DIHAPUS
 * supaya tidak ada file yatim di storage privat.
 *
 * Dipisah dari Server Action agar bisa diuji langsung terhadap kongsi_dev tanpa sesi HTTP.
 */

export async function simpanBuktiDariBerkas(a: {
  orderId: string;
  jastiperUserId: string;
  file: File;
  kota?: string | null;
  provinsi?: string | null;
  idem: string;
}): Promise<{ status: "baru" | "sudah"; proof: JastipProofRow }> {
  const hasil = await prosesDanSimpanBukti(a.file, a.orderId);

  try {
    const r = await simpanBukti({
      order_id: a.orderId,
      jastiperUserId: a.jastiperUserId,
      storage_key: hasil.storage_key,
      hash_file: hasil.hash_file,
      exif_dibuang: true,
      kota: a.kota ?? null,
      provinsi: a.provinsi ?? null,
      idem: a.idem,
    });

    // Duplikat: berkas baru tidak direferensikan siapa pun → hapus.
    if (r.status === "sudah") await hapusFotoPrivat(hasil.storage_key);
    return r;
  } catch (e) {
    // Transaksi gagal (order tidak ada, bukan Jastiper pemilik, race, dsb.) → jangan tinggalkan file.
    await hapusFotoPrivat(hasil.storage_key);
    throw e;
  }
}

/** Foto resi manual: berkas asli → storage privat → `inputResi` (validasi kunci di domain). */
export async function simpanResiDariBerkas(a: {
  orderId: string;
  jastiperUserId: string;
  resi: string;
  file: File;
  idem: string;
}): Promise<{ handover: JastipHandoverRow; baru: boolean }> {
  const hasil = await prosesDanSimpanFoto(a.file, a.orderId, "resi");

  try {
    const h = await inputResi(a.orderId, a.jastiperUserId, a.resi, hasil.storage_key, a.idem);
    // `inputResi` mengembalikan serah-terima lama bila sudah ada → berkas baru tidak dipakai.
    if (h.resi_foto_key !== hasil.storage_key) {
      await hapusFotoPrivat(hasil.storage_key);
      return { handover: h, baru: false };
    }
    return { handover: h, baru: true };
  } catch (e) {
    await hapusFotoPrivat(hasil.storage_key);
    throw e;
  }
}

/** Foto bukti sengketa: berkas asli → storage privat → `bukaSengketa` (validasi kunci di domain). */
export async function simpanSengketaDariBerkas(a: {
  orderId: string;
  userId: string;
  alasan: string;
  file: File;
  idem: string;
}): Promise<{ dispute: JastipDisputeRow; baru: boolean }> {
  const hasil = await prosesDanSimpanFoto(a.file, a.orderId, "sengketa");

  try {
    const d = await bukaSengketa({
      order_id: a.orderId,
      userId: a.userId,
      alasan: a.alasan,
      foto_key: hasil.storage_key,
      idem: a.idem,
    });
    if (d.foto_key !== hasil.storage_key) {
      await hapusFotoPrivat(hasil.storage_key);
      return { dispute: d, baru: false };
    }
    return { dispute: d, baru: true };
  } catch (e) {
    await hapusFotoPrivat(hasil.storage_key);
    throw e;
  }
}
