import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

async function main() {
  const { simpanFotoPenawaran, hapusFotoPenawaran } = await import("@/lib/storage/jastip-listing");
  const { UPLOAD_DIR } = await import("@/lib/uploads");
  const masukan = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#d0451f" } })
    .jpeg().withExif({ IFD0: { Copyright: "uji-metadata-pribadi" } }).toBuffer();
  assert.ok((await sharp(masukan).metadata()).exif, "fixture harus mengandung EXIF");
  const foto = new File([new Uint8Array(masukan)], "uji.jpg", { type: "image/jpeg" });
  const url = await simpanFotoPenawaran(foto);
  assert.match(url, /^\/uploads\/jastiper\/penawaran\/[a-f0-9-]{36}\.jpg$/);
  const abs = path.join(UPLOAD_DIR, url.replace(/^\/uploads\//, ""));
  try {
    const hasil = await readFile(abs);
    const metadata = await sharp(hasil).metadata();
    assert.equal(metadata.format, "jpeg");
    assert.equal(metadata.exif, undefined, "EXIF tidak boleh terbit pada foto publik");
    assert.equal((await stat(abs)).mode & 0o777, 0o600);
    await assert.rejects(
      () => simpanFotoPenawaran(new File(["bukan foto"], "palsu.jpg", { type: "image/jpeg" })),
      /Foto harus/,
    );
    console.log("Foto publik: JPEG bersih tanpa EXIF, izin 0600, berkas palsu ditolak.");
  } finally {
    await hapusFotoPenawaran(url);
  }
  await assert.rejects(() => stat(abs), /ENOENT/);
  console.log("Pembersihan berkas setelah gagal/tes: lolos.");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
