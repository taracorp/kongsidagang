// Uji penyimpanan privat Bukti Beli Jastiper (MR-16) terhadap kongsi_dev.
// Membuktikan: berkas benar-benar tersimpan, EXIF/GPS dibuang DI SERVER, hash dihitung server,
// akses privat terotorisasi + diaudit, berkas dihapus bila transaksi gagal / duplikat, dan
// storage_key tidak bisa keluar dari folder privat (path traversal).
//
//   npx tsx --conditions=react-server scripts/uji/jastiper/bukti.ts
//
// Hanya memakai data uji berprefix "uji-bukti-" dan direktori unggah sementara di /tmp/opencode.

import { config } from "dotenv";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";

// Jangan menyentuh .uploads asli: arahkan UPLOAD_DIR ke folder uji SEBELUM modul storage diimpor.
const DIR_UJI = "/tmp/opencode/kd-uji-bukti";
process.env.UPLOAD_DIR = DIR_UJI;

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

// sharp mendukung IFD GPS saat runtime, tetapi tipe publik `Exif` belum memuatnya.
const exifUji = {
  IFD0: { Make: "UjiCam", Model: "GPSX" },
  GPS: { GPSLatitude: "1/1 2/1 3/1", GPSLatitudeRef: "S" },
} as unknown as Parameters<Sharp["withExif"]>[0];

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  const { simpanBuktiDariBerkas } = await import("@/lib/domain/jastiper/bukti-berkas");
  const { bacaBuktiPrivat, hapusBuktiPrivat } = await import("@/lib/storage/jastip-privat");

  let gagal = 0;
  const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) gagal++; };

  const ids = ["uji-bukti-p1", "uji-bukti-p2", "uji-bukti-j1", "uji-bukti-j2", "uji-bukti-admin"];
  const [P1, P2, J1, J2, ADM] = ids;
  const idemPrefix = "uji-bukti-idem-";

  const bersih = async () => {
    const orders = await jdb.jastipOrder.findMany({ where: { pemesan_id: { in: [P1, P2] } } });
    for (const o of orders) {
      await jdb.jastipProofAccess.deleteMany({ where: { proof: { order_id: o.id } } });
      await jdb.jastipProof.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipHandover.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentEvent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipOrder.deleteMany({ where: { id: o.id } });
    }
    await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: { in: ids } } });
    await jdb.jastiperProfile.deleteMany({ where: { user_id: { in: [J1, J2] } } });
    await jdb.staffRole.deleteMany({ where: { user_id: ADM } });
    await jdb.user.deleteMany({ where: { id: { in: ids } } });
  };

  await bersih();
  await rm(DIR_UJI, { recursive: true, force: true });
  await mkdir(DIR_UJI, { recursive: true });

  for (const id of ids) await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
  await jdb.staffRole.create({ data: { user_id: ADM, role: "admin" } });
  await jdb.jastiperProfile.create({ data: { user_id: J1, status: "aktif" } });
  await jdb.jastiperProfile.create({ data: { user_id: J2, status: "aktif" } });

  // Foto uji dengan EXIF GPS + Make/Model yang harus hilang setelah diproses server.
  const fotoKotor = await sharp({ create: { width: 96, height: 72, channels: 3, background: "#c0392b" } })
    .jpeg()
    .withExif(exifUji)
    .toBuffer();
  ok((await sharp(fotoKotor).metadata()).exif !== undefined, "fixture foto memang mengandung EXIF");
  const berkas = () => new File([new Uint8Array(fotoKotor)], "bukti.jpg", { type: "image/jpeg" });

  const buatOrder = async (idem: string) => {
    const offer = await J.buatOpenJastip(J1, {
      judul: "Barang uji Bukti", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    });
    const { order } = await J.terimaPenawaran(P1, offer.id, idem);
    await J.catatEventBayar({ external_id: `ext-${idem}`, order_id: order.id, amount: order.total_dana, tujuan: "dana", idem: order.idempotency_key });
    const o = await J.mulaiPembelian(order.id, J1, `${idem}-beli`);
    return o;
  };

  try {
    const order = await buatOrder(`${idemPrefix}o1`);
    ok(order.status === J.STATUS.sedang_membeli, "pesanan siap membeli (sedang_membeli)");

    const r1 = await simpanBuktiDariBerkas({
      orderId: order.id, jastiperUserId: J1, file: berkas(), kota: "Bukittinggi", provinsi: "Sumatera Barat",
      idem: `${idemPrefix}unggah-1`,
    });
    ok(r1.status === "baru", "unggahan pertama tercatat baru");
    ok(r1.proof.storage_key.startsWith("privat/jastip/"), "storage_key berada di privat/jastip/");
    ok(!r1.proof.storage_key.includes("/uploads/"), "storage_key bukan URL /uploads publik");

    const abs = path.join(DIR_UJI, r1.proof.storage_key);
    const tersimpan = await readFile(abs);
    ok(tersimpan.length > 0, "berkas benar-benar ada di disk");
    const info = await stat(abs);
    ok((info.mode & 0o777) === 0o600, `berkas privat hanya bisa dibaca pemilik (mode ${(info.mode & 0o777).toString(8)})`);
    ok(
      createHash("sha256").update(tersimpan).digest("hex") === r1.proof.hash_file,
      "hash_file = SHA-256 berkas yang benar-benar tersimpan",
    );
    const meta = await sharp(tersimpan).metadata();
    ok(meta.format === "jpeg", "berkas tersimpan adalah JPEG hasil server");
    ok(meta.exif === undefined && !tersimpan.includes(Buffer.from("UjiCam")), "EXIF/GPS/perangkat dibuang di server");
    ok(r1.proof.exif_dibuang === true, "baris DB menandai exif_dibuang = true");
    ok(r1.proof.kota === "Bukittinggi" && r1.proof.provinsi === "Sumatera Barat", "lokasi deklaratif tersimpan");

    const setelah = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(setelah.status === J.STATUS.menunggu_serah_terima, "status pesanan berpindah ke menunggu_serah_terima");

    // Akses privat + audit
    const pemesan = await J.aksesBukti(r1.proof.id, P1, "biasa");
    ok(pemesan?.id === r1.proof.id, "pemesan boleh membaca bukti");
    ok((await J.aksesBukti(r1.proof.id, P2, "biasa")) === null, "orang lain (bukan pihak pesanan) DITOLAK");
    ok((await J.aksesBukti(r1.proof.id, ADM, "admin"))?.id === r1.proof.id, "admin sengketa boleh membaca");
    const audit = await jdb.jastipProofAccess.count({ where: { proof_id: r1.proof.id } });
    ok(audit >= 2, "setiap akses tercatat di jastip_proof_access");

    // Baca berkas lewat helper privat (dipakai route terotorisasi)
    const baca = await bacaBuktiPrivat(r1.proof.storage_key);
    ok(baca !== null && baca.buffer.equals(tersimpan), "bacaBuktiPrivat mengembalikan byte yang sama");
    ok((await bacaBuktiPrivat("../.env.local")) === null, "traversal '../.env.local' ditolak");
    ok((await bacaBuktiPrivat("privat/jastip/../../.env.local")) === null, "traversal di dalam privat/ ditolak");
    ok((await bacaBuktiPrivat("barter/lain.jpg")) === null, "key di luar privat/jastip ditolak");

    // Duplikat: hash sama → tidak menambah baris & berkas baru dihapus
    const dirOrder = path.dirname(abs);
    const sebelumDup = (await readdir(dirOrder)).length;
    const r2 = await simpanBuktiDariBerkas({
      orderId: order.id, jastiperUserId: J1, file: berkas(), idem: `${idemPrefix}unggah-2`,
    });
    const sesudahDup = (await readdir(dirOrder)).length;
    ok(r2.status === "sudah" && r2.proof.id === r1.proof.id, "unggahan duplikat dikenali (tidak ada baris kedua)");
    ok(sesudahDup === sebelumDup, "berkas duplikat dihapus dari storage privat");
    ok((await jdb.jastipProof.count({ where: { order_id: order.id } })) === 1, "tetap satu baris bukti aktif");

    // Transaksi gagal (bukan Jastiper pemilik) → berkas yang sudah ditulis DIHAPUS
    const order2 = await buatOrder(`${idemPrefix}o2`);

    // Berkas bukan gambar ditolak SEBELUM disimpan (MIME klien tidak dipercaya).
    let pesanBukanFoto = "";
    try {
      await simpanBuktiDariBerkas({
        orderId: order2.id, jastiperUserId: J1,
        file: new File([new TextEncoder().encode("bukan foto")], "palsu.txt", { type: "image/jpeg" }),
        idem: `${idemPrefix}bukan-foto`,
      });
    } catch (e) {
      pesanBukanFoto = e instanceof Error ? e.message : String(e);
    }
    ok(/harus foto JPG/i.test(pesanBukanFoto), "berkas non-gambar ditolak walau MIME klien 'image/jpeg'");
    const dir2 = path.join(DIR_UJI, "privat", "jastip", order2.id);
    let pesan = "";
    try {
      await simpanBuktiDariBerkas({
        orderId: order2.id, jastiperUserId: J2, file: berkas(), idem: `${idemPrefix}gagal-1`,
      });
    } catch (e) {
      pesan = e instanceof Error ? e.message : String(e);
    }
    ok(/pemilik|bukan|Hanya Jastiper/i.test(pesan) || pesan.length > 0, "unggahan oleh bukan pemilik ditolak");
    const isiDir2 = await readdir(dir2).catch(() => [] as string[]);
    ok(isiDir2.length === 0, "berkas yatim dihapus saat transaksi gagal");

    // Order tidak ada → gagal bersih
    let pesan2 = "";
    try {
      await simpanBuktiDariBerkas({ orderId: "uji-bukti-order-hantu", jastiperUserId: J1, file: berkas(), idem: `${idemPrefix}gagal-2` });
    } catch (e) {
      pesan2 = e instanceof Error ? e.message : String(e);
    }
    ok(pesan2.length > 0, "order tidak ada ditolak");
    const dirHantu = path.join(DIR_UJI, "privat", "jastip", "uji-bukti-order-hantu");
    ok((await readdir(dirHantu).catch(() => [] as string[])).length === 0, "tidak ada berkas yatim untuk order hantu");

    // order_id berbahaya ditolak sebelum menulis apa pun
    let pesan3 = "";
    try {
      await simpanBuktiDariBerkas({ orderId: "../../etc", jastiperUserId: J1, file: berkas(), idem: `${idemPrefix}gagal-3` });
    } catch (e) {
      pesan3 = e instanceof Error ? e.message : String(e);
    }
    ok(/tidak valid/i.test(pesan3), "order_id dengan path traversal ditolak");

    ok((await hapusBuktiPrivat(r1.proof.storage_key)) === true, "hapusBuktiPrivat menghapus berkas");
    ok((await bacaBuktiPrivat(r1.proof.storage_key)) === null, "berkas terhapus tidak bisa dibaca lagi");
  } finally {
    await bersih();
    await rm(DIR_UJI, { recursive: true, force: true });
  }

  console.log(gagal ? `\n${gagal} uji gagal.` : "\nSemua uji Bukti privat lulus.");
  if (gagal) process.exit(1);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
