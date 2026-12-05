// Uji DB development: listing baru ditinjau sebelum publik, keputusan tercatat.
import { config } from "dotenv";
import sharp from "sharp";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";

const PEMBUAT = "uji-moderasi-pembuat";
const ADMIN = "uji-moderasi-admin";

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const { kirimPenawaran, putusModerasiPenawaran } = await import("@/lib/domain/jastiper/penawaran");
  const { detailPermintaan, permintaanTersedia, detailPenawaran } = await import("@/lib/queries-jastiper");
  const { simpanFotoPenawaran, hapusFotoPenawaran } = await import("@/lib/storage/jastip-listing");
  const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#e7a24a" } }).jpeg().toBuffer();
  const fotoUrl = await simpanFotoPenawaran(new File([Uint8Array.from(jpeg)], "buku.jpg", { type: "image/jpeg" }));
  const fotoDraf = await simpanFotoPenawaran(new File([Uint8Array.from(jpeg)], "draf.jpg", { type: "image/jpeg" }));
  const httpBase = process.env.MODERASI_HTTP_BASE;
  async function bersih() {
    await jdb.jastipOffer.deleteMany({ where: { offer_root_id: { not: null }, dibuat_oleh: ADMIN } });
    await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: PEMBUAT } });
    await jdb.notification.deleteMany({ where: { user_id: { in: [PEMBUAT, ADMIN] } } });
    await jdb.user.deleteMany({ where: { id: { in: [PEMBUAT, ADMIN] } } });
  }
  await bersih();
  for (const id of [PEMBUAT, ADMIN]) await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
  try {
    const drafBelumDitinjau = await jdb.jastipOffer.create({ data: {
      jenis: "request_jastip", judul: "Draft privat", foto_url: fotoDraf,
      harga_barang: 30_000, jasa_jastiper: 0, biaya_layanan: 4_000, total: 34_000,
      kuota: 1, tenggat_slot: new Date(Date.now() + 86_400_000), tenggat_event: new Date(Date.now() + 172_800_000),
      status: "draf", pemesan_id: PEMBUAT, dibuat_oleh: PEMBUAT,
    } });
    if (await detailPermintaan(drafBelumDitinjau.id) ||
        (await permintaanTersedia()).some((p) => p.id === drafBelumDitinjau.id)) {
      throw new Error("Draft tanpa persetujuan moderator tampil ke publik.");
    }
    let ditolakSebelumModerasi = false;
    try {
      await kirimPenawaran(ADMIN, drafBelumDitinjau.id, {
        judul: "Buku tersedia", foto_url: fotoDraf,
        biaya: { harga_barang: 30_000, jasa_jastiper: 5_000 }, kuota: 1,
        tenggat_slot: new Date(Date.now() + 86_400_000), tenggat_event: new Date(Date.now() + 172_800_000),
      });
    } catch (e) { ditolakSebelumModerasi = (e as Error).message.includes("tidak tersedia"); }
    if (!ditolakSebelumModerasi) throw new Error("Jastiper dapat menjawab draft tanpa moderasi.");
    if (httpBase) {
      const r = await fetch(`${httpBase}${fotoDraf}`);
      if (r.status !== 404) throw new Error(`Foto draft tanpa moderasi terbuka: HTTP ${r.status}`);
    }
    const tawaran = await jdb.jastipOffer.create({ data: {
      jenis: "open_jastip", judul: "Buku uji moderasi", foto_url: fotoUrl,
      harga_barang: 30_000, jasa_jastiper: 5_000, biaya_layanan: 4_000, total: 39_000,
      kuota: 2, tenggat_slot: new Date(Date.now() + 86_400_000), tenggat_event: new Date(Date.now() + 172_800_000),
      status: "menunggu_tinjauan", dibuat_oleh: PEMBUAT,
    } });
    if (httpBase) {
      const r = await fetch(`${httpBase}${fotoUrl}`);
      if (r.status !== 404) throw new Error(`Foto pending terbuka untuk tamu: HTTP ${r.status}`);
    }
    let gagalSendiri = false;
    try { await putusModerasiPenawaran(tawaran.id, PEMBUAT, "setuju", "Buku legal"); }
    catch (e) { gagalSendiri = (e as Error).message.includes("miliknya sendiri"); }
    if (!gagalSendiri) throw new Error("Admin pemilik listing harus ditolak.");
    const hasil = await putusModerasiPenawaran(tawaran.id, ADMIN, "setuju", "Buku aman untuk MVP");
    const tersimpan = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: tawaran.id } });
    if (hasil.status !== "terbit" || tersimpan.status !== "terbit" || tersimpan.moderasi_oleh !== ADMIN ||
      tersimpan.moderasi_alasan !== "Buku aman untuk MVP" || !tersimpan.moderasi_at) {
      throw new Error("Keputusan moderator tidak tersimpan lengkap.");
    }
    if (httpBase) {
      const r = await fetch(`${httpBase}${fotoUrl}`);
      if (r.status !== 200 || !r.headers.get("cache-control")?.startsWith("public")) {
        throw new Error(`Foto disetujui tidak terbuka publik: HTTP ${r.status}`);
      }
    }
    let gagalUlang = false;
    try { await putusModerasiPenawaran(tawaran.id, ADMIN, "tolak", "Keputusan kedua"); }
    catch (e) { gagalUlang = (e as Error).message.includes("sudah diputus"); }
    if (!gagalUlang) throw new Error("Keputusan ulang harus ditolak.");
    const permintaan = await jdb.jastipOffer.create({ data: {
      jenis: "request_jastip", judul: "Cari buku uji", foto_url: fotoUrl,
      harga_barang: 30_000, jasa_jastiper: 0, biaya_layanan: 4_000, total: 34_000,
      kuota: 1, tenggat_slot: new Date(Date.now() + 86_400_000), tenggat_event: new Date(Date.now() + 172_800_000),
      status: "menunggu_tinjauan", pemesan_id: PEMBUAT, dibuat_oleh: PEMBUAT,
    } });
    if (await detailPermintaan(permintaan.id)) throw new Error("Permintaan pending tampil publik.");
    await putusModerasiPenawaran(permintaan.id, ADMIN, "setuju", "Buku aman untuk dicari");
    if (!(await detailPermintaan(permintaan.id))) throw new Error("Permintaan disetujui tidak tampil.");
    if (!(await permintaanTersedia()).some((p) => p.id === permintaan.id)) throw new Error("Permintaan tidak masuk antrean.");

    const jawaban = await jdb.jastipOffer.create({ data: {
      jenis: "request_jastip", judul: "Buku tersedia", foto_url: fotoUrl,
      harga_barang: 30_000, jasa_jastiper: 5_000, biaya_layanan: 4_000, total: 39_000,
      kuota: 1, tenggat_slot: new Date(Date.now() + 86_400_000), tenggat_event: new Date(Date.now() + 172_800_000),
      status: "menunggu_tinjauan", pemesan_id: PEMBUAT, dibuat_oleh: ADMIN, offer_root_id: permintaan.id,
    } });
    await jdb.jastipOffer.update({ where: { id: permintaan.id }, data: { status: "ditutup" } });
    if (await detailPenawaran(jawaban.id, PEMBUAT)) throw new Error("Jawaban pending tampil ke pemesan.");
    await putusModerasiPenawaran(jawaban.id, PEMBUAT, "tolak", "Harga belum sesuai");
    if (!(await detailPermintaan(permintaan.id))) throw new Error("Permintaan tidak dibuka lagi setelah jawaban ditolak.");
    console.log("Moderasi listing DB: tinjauan diri ditolak, putusan tercatat, publikasi sekali.");
  } finally {
    await bersih();
    await hapusFotoPenawaran(fotoUrl);
    await hapusFotoPenawaran(fotoDraf);
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
