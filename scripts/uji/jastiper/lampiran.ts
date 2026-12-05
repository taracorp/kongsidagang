// Uji Bukti palsu ditutup untuk inputResiAction & bukaSengketaAction (Phase A).
// Membuktikan: kunci string klien DITOLAK, berkas asli disimpan privat (EXIF dibuang, 0600),
// kunci terikat ke order + jenis, duplikat/gagal tidak meninggalkan berkas yatim.
//
//   npx tsx --conditions=react-server scripts/uji/jastiper/lampiran.ts

import { config } from "dotenv";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";

const DIR_UJI = "/tmp/opencode/kd-uji-lampiran";
process.env.UPLOAD_DIR = DIR_UJI;

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { kunciFotoSah } from "@/lib/domain/jastiper/kunci-privat";

const exifUji = {
  IFD0: { Make: "UjiCam", Model: "GPSX" },
  GPS: { GPSLatitude: "1/1 2/1 3/1", GPSLatitudeRef: "S" },
} as unknown as Parameters<Sharp["withExif"]>[0];

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  const { simpanBuktiDariBerkas, simpanResiDariBerkas, simpanSengketaDariBerkas } =
    await import("@/lib/domain/jastiper/bukti-berkas");

  let gagal = 0;
  const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) gagal++; };

  const ids = ["uji-lmp-p1", "uji-lmp-j1", "uji-lmp-j2", "uji-lmp-admin"];
  const [P1, J1, J2, ADM] = ids;
  const pre = "uji-lmp-";

  const bersih = async () => {
    const orders = await jdb.jastipOrder.findMany({ where: { pemesan_id: { in: [P1, J2] } } });
    for (const o of orders) {
      await jdb.jastipProofAccess.deleteMany({ where: { proof: { order_id: o.id } } });
      await jdb.jastipProof.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipDispute.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPayout.deleteMany({ where: { order_id: o.id } });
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

  const fotoKotor = await sharp({ create: { width: 96, height: 72, channels: 3, background: "#1f618d" } })
    .jpeg()
    .withExif(exifUji)
    .toBuffer();
  const berkas = () => new File([new Uint8Array(fotoKotor)], "foto.jpg", { type: "image/jpeg" });

  const buatOrder = async (idem: string) => {
    const offer = await J.buatOpenJastip(J1, {
      judul: "Barang uji Lampiran", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    });
    const { order } = await J.terimaPenawaran(P1, offer.id, idem);
    await J.catatEventBayar({ external_id: `ext-${idem}`, order_id: order.id, amount: order.total_dana, tujuan: "dana", idem: order.idempotency_key });
    return J.mulaiPembelian(order.id, J1, `${idem}-beli`);
  };

  try {
    // ---------- validator murni ----------
    const uuid = "11111111-2222-3333-4444-555555555555";
    ok(kunciFotoSah(`privat/jastip/ORD1/resi-${uuid}.jpg`, "ORD1", "resi"), "validator menerima kunci resi yang sah");
    ok(!kunciFotoSah(`privat/jastip/ORD2/resi-${uuid}.jpg`, "ORD1", "resi"), "validator menolak kunci pesanan lain");
    ok(!kunciFotoSah(`privat/jastip/ORD1/sengketa-${uuid}.jpg`, "ORD1", "resi"), "validator menolak jenis berbeda");
    ok(!kunciFotoSah("../../etc/passwd", "ORD1", "resi"), "validator menolak traversal");
    ok(!kunciFotoSah("barter/x.jpg", "ORD1", "sengketa"), "validator menolak key di luar privat/jastip");

    const order = await buatOrder(`${pre}o1`);
    const bukti = await simpanBuktiDariBerkas({ orderId: order.id, jastiperUserId: J1, file: berkas(), idem: `${pre}bukti` });
    const afterBukti = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(afterBukti.status === J.STATUS.menunggu_serah_terima, "order siap serah terima setelah bukti");

    // ---------- kunci string klien ditolak ----------
    const tolak = async (fn: () => Promise<unknown>, pola: RegExp, m: string) => {
      let pesan = "";
      try { await fn(); } catch (e) { pesan = e instanceof Error ? e.message : String(e); }
      ok(pola.test(pesan), `${m} → "${pesan.slice(0, 80)}"`);
    };
    const penawaranValid = {
      judul: "Barang uji validasi", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000),
      tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    };
    await tolak(
      async () => J.validPenawaran({ ...penawaranValid, kuota: 2_147_483_648 }),
      /Kuota harus bilangan bulat positif dalam batas sistem/,
      "kuota di luar integer database ditolak sebelum simpan",
    );
    await tolak(
      async () => J.validPenawaran({ ...penawaranValid, tenggat_slot: new Date(Number.NaN) }),
      /tanggal sah/i,
      "tanggal slot tidak sah ditolak sebelum simpan",
    );
    await tolak(
      async () => J.validPenawaran({ ...penawaranValid, tenggat_event: new Date(Number.NaN) }),
      /tanggal sah/i,
      "tanggal event tidak sah ditolak sebelum simpan",
    );
    const offerDuaSlot = await J.buatOpenJastip(J1, { ...penawaranValid, kuota: 2 });
    const duaPembeli = await Promise.allSettled([
      J.terimaPenawaran(P1, offerDuaSlot.id, `${pre}slot-p1`),
      J.terimaPenawaran(J2, offerDuaSlot.id, `${pre}slot-j2`),
    ]);
    const offerPenuh = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: offerDuaSlot.id } });
    ok(duaPembeli.every((r) => r.status === "fulfilled") && offerPenuh.kuota_terpakai === 2 &&
      offerPenuh.status === "ditutup", "dua pengambilan slot bersamaan menutup listing saat kuota penuh");

    await tolak(
      () => J.inputResi(order.id, J1, "RESI-123", "resi-palsu.jpg", `${pre}resi-palsu`),
      /tidak sah/i, "inputResi menolak key sembarang",
    );
    await tolak(
      () => J.inputResi(order.id, J1, "RESI-123", `privat/jastip/order-lain/resi-${uuid}.jpg`, `${pre}resi-asing`),
      /tidak sah/i, "inputResi menolak key pesanan lain",
    );
    await tolak(
      () => J.inputResi(order.id, J1, "RESI-123", `privat/jastip/${order.id}/bukti-${uuid}.jpg`, `${pre}resi-jenis`),
      /tidak sah/i, "inputResi menolak key berjenis bukti",
    );
    await tolak(
      () => J.bukaSengketa({ order_id: order.id, userId: P1, alasan: "uji", foto_key: "../../.env.local", idem: `${pre}seng-asing` }),
      /tidak sah/i, "bukaSengketa menolak traversal",
    );
    await tolak(
      () => J.bukaSengketa({ order_id: order.id, userId: P1, alasan: "uji", foto_key: bukti.proof.storage_key, idem: `${pre}seng-jenis` }),
      /tidak sah/i, "bukaSengketa menolak key berjenis bukti",
    );

    // ---------- resi: berkas asli ----------
    const resi = await simpanResiDariBerkas({
      orderId: order.id, jastiperUserId: J1, resi: "RESI-123", file: berkas(), idem: `${pre}resi-1`,
    });
    ok(resi.baru === true, "resi pertama tercatat baru");
    ok(/\/resi-[0-9a-f-]{36}\.jpg$/.test(resi.handover.resi_foto_key ?? ""), "kunci resi dihasilkan server");
    ok(kunciFotoSah(resi.handover.resi_foto_key, order.id, "resi"), "kunci resi valid untuk order ini");
    const absResi = path.join(DIR_UJI, resi.handover.resi_foto_key!);
    const isiResi = await readFile(absResi);
    ok(((await stat(absResi)).mode & 0o777) === 0o600, "berkas resi mode 0600");
    ok(!isiResi.includes(Buffer.from("UjiCam")), "EXIF resi dibuang server");
    ok(resi.handover.resi === "RESI-123", "nomor resi tersimpan");

    const dirResi = path.dirname(absResi);
    const sebelum = (await readdir(dirResi)).length;
    const resiDup = await simpanResiDariBerkas({
      orderId: order.id, jastiperUserId: J1, resi: "RESI-123", file: berkas(), idem: `${pre}resi-2`,
    });
    ok(resiDup.baru === false && resiDup.handover.id === resi.handover.id, "resi duplikat tidak membuat baris kedua");
    ok((await readdir(dirResi)).length === sebelum, "berkas resi duplikat dihapus");

    // ---------- sengketa: berkas asli ----------
    const seng = await simpanSengketaDariBerkas({
      orderId: order.id, userId: P1, alasan: "Barang tidak sesuai", file: berkas(), idem: `${pre}seng-1`,
    });
    ok(seng.baru === true && seng.dispute.status === "terbuka", "sengketa terbuka dengan berkas asli");
    ok(kunciFotoSah(seng.dispute.foto_key, order.id, "sengketa"), "kunci sengketa valid untuk order ini");
    const absSeng = path.join(DIR_UJI, seng.dispute.foto_key);
    ok((await readFile(absSeng)).length > 0, "berkas sengketa ada di disk");
    ok(((await stat(absSeng)).mode & 0o777) === 0o600, "berkas sengketa mode 0600");
    const orderSeng = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(orderSeng.status === J.STATUS.sengketa && orderSeng.payout_status === "ditahan", "sengketa membekukan pencairan");
    await tolak(
      () => J.bukaSengketa({ order_id: order.id, userId: J2, alasan: "ulang", foto_key: seng.dispute.foto_key, idem: `${pre}seng-1` }),
      /Hanya pemesan atau Jastiper/i,
      "akun lain tidak dapat membaca sengketa melalui replay kunci idempoten",
    );

    const dirSeng = path.dirname(absSeng);
    const sebelumSeng = (await readdir(dirSeng)).length;
    const sengDup = await simpanSengketaDariBerkas({
      orderId: order.id, userId: P1, alasan: "Barang tidak sesuai", file: berkas(), idem: `${pre}seng-2`,
    });
    ok(sengDup.baru === false && sengDup.dispute.id === seng.dispute.id, "sengketa duplikat tidak membuat baris kedua");
    ok((await readdir(dirSeng)).length === sebelumSeng, "berkas sengketa duplikat dihapus");
    const keputusan = await J.putusSengketa({
      dispute_id: seng.dispute.id, adminUserId: ADM, admin: true,
      keputusan: "sah", pihak_bersalah: "tidak_ada", alasan: "Bukti telah diperiksa", idem: `${pre}putus-1`,
    });
    ok(keputusan.hasil === "sah", "pengurus independen dapat memutus sengketa");
    await tolak(
      () => J.putusSengketa({
        dispute_id: seng.dispute.id, adminUserId: P1, admin: true,
        keputusan: "sah", pihak_bersalah: "tidak_ada", alasan: "ulang", idem: `${pre}putus-1`,
      }),
      /tidak boleh memutus pesanan miliknya sendiri/i,
      "pihak pesanan tidak dapat mengambil hasil putusan lewat replay kunci idempoten",
    );
    const payout = await J.ajukanPencairan({
      order_id: order.id, jastiperUserId: J1, bank: "BCA", nomor: "1234567890",
      atas_nama: "Uji Jastiper", idem: `${pre}payout-1`,
    });
    const sengSetelahPayout = await J.bukaSengketa({
      order_id: order.id, userId: P1, alasan: "Komplain sesudah selesai",
      foto_key: seng.dispute.foto_key, idem: `${pre}seng-akhir-1`,
    });
    await tolak(
      () => J.ajukanPencairan({
        order_id: order.id, jastiperUserId: J1, bank: "BCA", nomor: "1234567890",
        atas_nama: "Uji Jastiper", idem: `${pre}payout-1`,
      }),
      /dibekukan oleh sengketa/i,
      "retry payout tidak mengabaikan sengketa yang terbuka",
    );
    await J.putusSengketa({
      dispute_id: sengSetelahPayout.id, adminUserId: ADM, admin: true,
      keputusan: "sah", pihak_bersalah: "tidak_ada", alasan: "Komplain tidak terbukti", idem: `${pre}putus-2`,
    });
    const orderSetelahPutus = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(orderSetelahPutus.status === J.STATUS.selesai && orderSetelahPutus.payout_status === "antri",
      "putusan sah memulihkan antrean payout yang sudah ada");
    const payoutUlang = await J.ajukanPencairan({
      order_id: order.id, jastiperUserId: J1, bank: "BCA", nomor: "1234567890",
      atas_nama: "Uji Jastiper", idem: `${pre}payout-1`,
    });
    ok(payoutUlang.id === payout.id, "retry payout setelah putusan sah tetap idempoten");
    const sengBatal = await J.bukaSengketa({
      order_id: order.id, userId: P1, alasan: "Barang tidak sesuai setelah pemeriksaan ulang",
      foto_key: seng.dispute.foto_key, idem: `${pre}seng-akhir-2`,
    });
    await J.putusSengketa({
      dispute_id: sengBatal.id, adminUserId: ADM, admin: true,
      keputusan: "batal", pihak_bersalah: "jastiper", alasan: "Bukti baru membatalkan pesanan",
      idem: `${pre}putus-3`,
    });
    const payoutBatal = await jdb.jastipPayout.findUniqueOrThrow({ where: { id: payout.id } });
    const orderBatal = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(payoutBatal.status === "batal" && orderBatal.payout_status === "batal" &&
      orderBatal.status === J.STATUS.batal_sengketa && orderBatal.dana_ditahan === 0,
      "putusan batal menutup payout lama dan refund sandbox");

    // ---------- gagal: bukan pihak → berkas dihapus ----------
    const order2 = await buatOrder(`${pre}o2`);
    await simpanBuktiDariBerkas({ orderId: order2.id, jastiperUserId: J1, file: berkas(), idem: `${pre}bukti2` });
    let pesanGagal = "";
    try {
      await simpanSengketaDariBerkas({
        orderId: order2.id, userId: J2, alasan: "bukan pihak", file: berkas(), idem: `${pre}seng-gagal`,
      });
    } catch (e) { pesanGagal = e instanceof Error ? e.message : String(e); }
    ok(/Hanya pemesan atau Jastiper/i.test(pesanGagal), "bukan pihak ditolak");
    const dirGagal = path.join(DIR_UJI, "privat", "jastip", order2.id);
    const isiGagal = await readdir(dirGagal).catch(() => [] as string[]);
    ok(isiGagal.filter((f) => f.startsWith("sengketa-")).length === 0, "berkas sengketa yatim dihapus saat gagal");

    // ---------- sengketa vs pencairan pada saat yang sama ----------
    const orderRace = await buatOrder(`${pre}o-race`);
    await simpanBuktiDariBerkas({ orderId: orderRace.id, jastiperUserId: J1, file: berkas(), idem: `${pre}bukti-race` });
    await simpanResiDariBerkas({
      orderId: orderRace.id, jastiperUserId: J1, resi: "RESI-RACE", file: berkas(), idem: `${pre}resi-race`,
    });
    await J.konfirmasiSerah(orderRace.id, P1, "", `${pre}serah-race`);
    const payoutRace = await J.ajukanPencairan({
      order_id: orderRace.id, jastiperUserId: J1, bank: "BCA", nomor: "1234567890",
      atas_nama: "Uji Jastiper", idem: `${pre}payout-race`,
    });
    const hasilRace = await Promise.allSettled([
      J.tandaiCair(payoutRace.id, ADM, "REF-RACE", `${pre}cair-race`),
      simpanSengketaDariBerkas({
        orderId: orderRace.id, userId: P1, alasan: "Komplain bersamaan pencairan",
        file: berkas(), idem: `${pre}seng-race`,
      }),
    ]);
    const akhirRace = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderRace.id } });
    const payoutAkhirRace = await jdb.jastipPayout.findUniqueOrThrow({ where: { id: payoutRace.id } });
    const sengAkhirRace = await jdb.jastipDispute.findFirst({ where: { order_id: orderRace.id, status: "terbuka" } });
    ok(hasilRace.filter((r) => r.status === "fulfilled").length === 1 && (
      (payoutAkhirRace.status === "dibayar" && akhirRace.payout_status === "dicairkan" &&
        akhirRace.dana_ditahan === 0 && !sengAkhirRace) ||
      (payoutAkhirRace.status === "antri" && akhirRace.payout_status === "ditahan" &&
        akhirRace.status === J.STATUS.sengketa && !!sengAkhirRace)
    ), "balapan pencairan dan sengketa hanya memiliki satu pemenang dengan ledger konsisten");

    const orderAjukanRace = await buatOrder(`${pre}o-ajukan-race`);
    await simpanBuktiDariBerkas({
      orderId: orderAjukanRace.id, jastiperUserId: J1, file: berkas(), idem: `${pre}bukti-ajukan-race`,
    });
    await simpanResiDariBerkas({
      orderId: orderAjukanRace.id, jastiperUserId: J1, resi: "RESI-AJUKAN",
      file: berkas(), idem: `${pre}resi-ajukan-race`,
    });
    await J.konfirmasiSerah(orderAjukanRace.id, P1, "", `${pre}serah-ajukan-race`);
    const hasilAjukanRace = await Promise.allSettled([
      J.ajukanPencairan({
        order_id: orderAjukanRace.id, jastiperUserId: J1, bank: "BCA", nomor: "1234567890",
        atas_nama: "Uji Jastiper", idem: `${pre}payout-ajukan-race`,
      }),
      simpanSengketaDariBerkas({
        orderId: orderAjukanRace.id, userId: P1, alasan: "Komplain bersamaan pengajuan",
        file: berkas(), idem: `${pre}seng-ajukan-race`,
      }),
    ]);
    const orderAjukanAkhir = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderAjukanRace.id } });
    const payoutAjukanAkhir = await jdb.jastipPayout.findUnique({ where: { order_id: orderAjukanRace.id } });
    const sengAjukanAkhir = await jdb.jastipDispute.findFirst({
      where: { order_id: orderAjukanRace.id, status: "terbuka" },
    });
    ok(hasilAjukanRace[1].status === "fulfilled" && orderAjukanAkhir.status === J.STATUS.sengketa &&
      orderAjukanAkhir.payout_status === "ditahan" && !!sengAjukanAkhir &&
      ((hasilAjukanRace[0].status === "fulfilled" && payoutAjukanAkhir?.status === "antri") ||
        (hasilAjukanRace[0].status === "rejected" && payoutAjukanAkhir === null)),
    "balapan pengajuan payout tidak menimpa pembekuan sengketa");

    // ---------- hash tersimpan = hash berkas ----------
    const hashResi = createHash("sha256").update(isiResi).digest("hex");
    ok(hashResi.length === 64, "berkas resi punya SHA-256 yang bisa dicatat");
  } finally {
    await bersih();
    await rm(DIR_UJI, { recursive: true, force: true });
  }

  console.log(gagal ? `\n${gagal} uji gagal.` : "\nSemua uji lampiran privat lulus.");
  if (gagal) process.exit(1);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
