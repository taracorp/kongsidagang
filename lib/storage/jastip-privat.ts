import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { UPLOAD_DIR } from "@/lib/uploads";
import type { JenisFotoPrivat } from "@/lib/domain/jastiper/kunci-privat";

// Foto privat Jastiper = data privat (UU PDP). TIDAK PERNAH disajikan lewat /uploads publik.
// Berkas disimpan di <UPLOAD_DIR>/privat/jastip/<order>/<jenis>-<uuid>.jpg dan hanya bisa dibaca
// lewat route terotorisasi setelah cek akses + audit.
//
// EXIF/GPS/perangkat/serial dibuang DI SERVER: foto di-decode ulang oleh sharp (auto-orient),
// lalu di-encode ulang sebagai JPEG. Metadata tidak ikut karena tidak pernah diminta ditulis.

export const PREFIX_PRIVAT = "privat/jastip";
const AKAR_PRIVAT = path.join(UPLOAD_DIR, "privat", "jastip");
const MAX_BYTES = 8 * 1024 * 1024;

export type FotoTersimpan = {
  storage_key: string;
  hash_file: string;
  exif_dibuang: true;
  mime: "image/jpeg";
  bytes: number;
};

/** order_id dipakai sebagai nama folder; batasi ke karakter aman (anti path traversal). */
function orderAman(orderId: string): string {
  const v = String(orderId ?? "").trim();
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(v) || v === "." || v === "..") {
    throw new Error("order_id tidak valid untuk penyimpanan foto privat.");
  }
  return v;
}

/** Cek magic bytes — MIME dari klien tidak dipercaya. */
function jenisGambar(buf: Buffer): "jpeg" | "png" | "webp" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "png";
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "webp";
  }
  return null;
}

/**
 * Proses foto di server lalu simpan ke storage privat.
 * Mengembalikan storage_key (relatif UPLOAD_DIR), SHA-256 berkas BERSIH, dan ukuran.
 * Tidak pernah mengembalikan URL publik.
 */
export async function prosesDanSimpanFoto(
  file: File,
  orderId: string,
  jenis: JenisFotoPrivat,
): Promise<FotoTersimpan> {
  if (!(file instanceof File) || file.size <= 0) throw new Error("Foto wajib diunggah.");
  if (file.size > MAX_BYTES) throw new Error("Foto maksimal 8 MB.");

  const mentah = Buffer.from(await file.arrayBuffer());
  if (!jenisGambar(mentah)) throw new Error("Berkas harus foto JPG, PNG, atau WEBP.");

  let bersih: Buffer;
  try {
    // rotate() membaca orientasi EXIF lalu orientasi itu TIDAK ditulis ulang; jpeg() tanpa
    // withMetadata() membuang seluruh EXIF/XMP/IPTC/GPS. flatten() mencegah latar transparan jadi hitam.
    bersih = await sharp(mentah, { failOn: "error" })
      .rotate()
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new Error("Foto tidak bisa diproses. Silakan ambil ulang.");
  }
  if (!jenisGambar(bersih)) throw new Error("Hasil pemrosesan foto tidak valid.");

  const hash_file = createHash("sha256").update(bersih).digest("hex");
  const rel = path.posix.join(PREFIX_PRIVAT, orderAman(orderId), `${jenis}-${randomUUID()}.jpg`);
  const abs = path.join(UPLOAD_DIR, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp`;
  try {
    await writeFile(tmp, bersih, { mode: 0o600 });
    await rename(tmp, abs);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }

  return { storage_key: rel, hash_file, exif_dibuang: true, mime: "image/jpeg", bytes: bersih.length };
}

/** Bukti Beli (nama lama dipertahankan agar pemanggil MR-16 tidak berubah). */
export async function prosesDanSimpanBukti(file: File, orderId: string): Promise<FotoTersimpan> {
  return prosesDanSimpanFoto(file, orderId, "bukti");
}

/** Resolve hanya key di bawah privat/jastip — tolak path traversal dan key asing. */
function absPrivat(storageKey: string): string | null {
  const key = String(storageKey ?? "").replace(/\\/g, "/");
  if (!key.startsWith(`${PREFIX_PRIVAT}/`)) return null;
  const abs = path.resolve(UPLOAD_DIR, key);
  const akar = path.resolve(AKAR_PRIVAT);
  if (abs !== akar && !abs.startsWith(`${akar}${path.sep}`)) return null;
  return abs;
}

/** Baca berkas privat. Null bila tidak ada / key tidak sah. Tidak pernah dipakai untuk URL publik. */
export async function bacaFotoPrivat(
  storageKey: string,
): Promise<{ buffer: Buffer; mime: string } | null> {
  const abs = absPrivat(storageKey);
  if (!abs) return null;
  try {
    const buffer = await readFile(abs);
    return { buffer, mime: "image/jpeg" };
  } catch {
    return null;
  }
}

/** Alias lama (Bukti Beli). */
export const bacaBuktiPrivat = bacaFotoPrivat;

/** Hapus berkas privat (dipakai saat transaksi DB gagal / unggahan duplikat). */
export async function hapusFotoPrivat(storageKey: string): Promise<boolean> {
  const abs = absPrivat(storageKey);
  if (!abs) return false;
  try {
    await unlink(abs);
    return true;
  } catch {
    return false;
  }
}

/** Alias lama (Bukti Beli). */
export const hapusBuktiPrivat = hapusFotoPrivat;
