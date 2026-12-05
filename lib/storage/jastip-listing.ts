import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { UPLOAD_DIR } from "@/lib/uploads";

const DIREKTORI = path.join(UPLOAD_DIR, "jastiper", "penawaran");
const MAX_BYTES = 5 * 1024 * 1024;

/** Foto penawaran bersifat publik; metadata kamera/GPS harus hilang sebelum diterbitkan. */
export async function simpanFotoPenawaran(file: File): Promise<string> {
  if (!(file instanceof File) || file.size <= 0) throw new Error("Foto penawaran wajib diunggah.");
  if (file.size > MAX_BYTES) throw new Error("Foto penawaran maksimal 5 MB.");
  const mentah = Buffer.from(await file.arrayBuffer());
  let bersih: Buffer;
  try {
    const metadata = await sharp(mentah, { failOn: "error", limitInputPixels: 25_000_000 }).metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format)) throw new Error("format");
    bersih = await sharp(mentah, { failOn: "error", limitInputPixels: 25_000_000 })
      .rotate()
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new Error("Foto harus JPG, PNG, atau WEBP yang valid.");
  }
  const nama = `${randomUUID()}.jpg`;
  await mkdir(DIREKTORI, { recursive: true, mode: 0o700 });
  const tujuan = path.join(DIREKTORI, nama);
  const sementara = `${tujuan}.tmp`;
  try {
    await writeFile(sementara, bersih, { mode: 0o600 });
    await rename(sementara, tujuan);
  } catch (e) {
    await unlink(sementara).catch(() => undefined);
    throw e;
  }
  return `/uploads/jastiper/penawaran/${nama}`;
}

/** Dipakai bila penawaran gagal disimpan; hanya URL hasil fungsi di atas yang boleh dihapus. */
export async function hapusFotoPenawaran(url: string): Promise<void> {
  const nama = url.match(/^\/uploads\/jastiper\/penawaran\/([a-f0-9-]{36}\.jpg)$/)?.[1];
  if (nama) await unlink(path.join(DIREKTORI, nama)).catch(() => undefined);
}
