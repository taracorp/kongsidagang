// Limit & reputasi Jastiper. Angka B1–B5 / C2–C4 / C6 masih <TBD>:
// sandbox membolehkan dengan catatan, produksi menolak lewat angkaUntukJalan/angka.

import { angka, angkaUntukJalan, modeSandbox } from "./aturan";
import type { JastipOfferRow, JastiperProfileRow } from "./db";

export type Putusan = { boleh: boolean; alasan?: string; sandbox: boolean; catatan: string[] };

function hasil(boleh: boolean, alasan: string | undefined, catatan: string[]): Putusan {
  return { boleh, alasan, sandbox: modeSandbox(), catatan };
}

/** C1–C4 + C6: syarat menjadi Jastiper dan membuka penawaran. */
export function periksaJastiper(p: JastiperProfileRow | null, sekarang = new Date()): Putusan {
  const catatan: string[] = [];
  if (!p) return hasil(false, "Profil Jastiper belum ada. Daftar sebagai Jastiper dulu.", catatan);
  if (p.status === "dicoret") return hasil(false, "Profil Jastiper dicoret.", catatan);
  if (p.status === "dibekukan") return hasil(false, "Profil Jastiper sedang dibekukan.", catatan);
  if (p.sanksi_until && p.sanksi_until > sekarang) {
    return hasil(false, "Jastiper sedang menjalani sanksi.", catatan);
  }
  if (p.status !== "aktif") return hasil(false, "Profil Jastiper belum disetujui pengurus.", catatan);

  if (modeSandbox()) {
    catatan.push("Ambang reputasi (C2/C3/C4) belum diputus — sandbox tidak memverifikasi angka.");
    return hasil(true, undefined, catatan);
  }
  for (const kode of ["C2", "C3", "C4"]) {
    angka(kode); // melempar bila masih <TBD>
  }
  if (p.rating_rata < angka("C2")) return hasil(false, "Rating Jastiper di bawah ambang.", catatan);
  if (p.pesanan_selesai < angka("C3")) return hasil(false, "Pesanan selesai belum mencapai ambang.", catatan);
  if (p.pembatalan + p.bukti_terlambat >= angka("C4")) return hasil(false, "Jastiper melewati ambang pelanggaran.", catatan);
  return hasil(true, undefined, catatan);
}

/** Mitra memilih kuota; B3/B4 adalah pengaman kapasitas dan nilai platform. */
export function periksaPenawaran(p: JastiperProfileRow | null, kuota: number, total: number, aktif: number): Putusan {
  const catatan: string[] = [];
  const profil = periksaJastiper(p);
  if (!profil.boleh) return hasil(false, profil.alasan, profil.catatan);
  if (!Number.isInteger(kuota) || kuota <= 0) return hasil(false, "Kuota harus lebih dari 0.", catatan);
  if (!Number.isInteger(total) || total <= 0) return hasil(false, "Total Dana Jastip harus lebih dari 0.", catatan);

  if (modeSandbox()) {
    catatan.push("B3/B4 masih <TBD> — sandbox hanya menegakkan aturan yang sudah dikunci.");
    return hasil(true, undefined, [...profil.catatan, ...catatan]);
  }
  if (aktif >= angka("B3")) return hasil(false, "Jastiper sudah mencapai batas pesanan aktif.", catatan);
  if (total > angka("B4")) return hasil(false, "Dana Jastip melebihi batas per pesanan.", catatan);
  return hasil(true, undefined, catatan);
}

/** B2/B5: pembatasan antrean & slot per pemesan. */
export function periksaPemesan(aktif: number, sudahAmbil: number): Putusan {
  const catatan: string[] = [];
  if (modeSandbox()) {
    catatan.push("B2/B5 masih <TBD> — sandbox tidak membatasi jumlah antrean.");
    return hasil(true, undefined, catatan);
  }
  if (aktif >= angka("B2")) return hasil(false, "Terlalu banyak pesanan aktif.", catatan);
  if (sudahAmbil >= angka("B5")) return hasil(false, "Slot per pemesan dalam penawaran ini sudah penuh.", catatan);
  return hasil(true, undefined, catatan);
}

/** Hitung tenggat bukti sejak transisi ke sedang_membeli (E2 = blocker). */
export function tenggatBukti(sekarang = new Date()): Date {
  const jam = angkaUntukJalan("E2");
  return new Date(sekarang.getTime() + jam * 3_600_000);
}

/** Hitung tenggat slot bayar (E1 = blocker). */
export function tenggatBayar(sekarang = new Date()): Date | null {
  if (modeSandbox()) return null; // sandbox: tidak ada expiry otomatis
  return new Date(sekarang.getTime() + angka("E1") * 60_000);
}

export function offerMilikJastiper(o: JastipOfferRow, profileId: string): boolean {
  return o.jastiper_id === profileId;
}
