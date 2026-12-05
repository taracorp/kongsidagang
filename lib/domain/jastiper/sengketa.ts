import "server-only";
import { STATUS, angka, modeSandbox, validIdem, type Pelaku } from "./aturan";
import {
  jdb, kabarJastip, kabarKetuaJastip, kabarPengurusJastip,
  type JastipDb, type JastipDisputeRow,
} from "./db";
import { kembalikanDana } from "./dana";
import { kunciFotoSah } from "./kunci-privat";
import { transisi } from "./state";

// Sengketa membekukan pencairan (PRD §7.2). Admin Sengketa tidak boleh memutus pesanan miliknya sendiri.
// Foto bukti wajib. Tidak ada pencairan "sementara".

const DARI_SENGKETA: readonly string[] = [
  STATUS.sedang_membeli, STATUS.bukti_terlambat, STATUS.menunggu_serah_terima, STATUS.selesai,
];

export async function bukaSengketa(a: {
  order_id: string;
  userId: string;
  alasan: string;
  foto_key: string;
  idem: string;
}): Promise<JastipDisputeRow> {
  const idem = validIdem(a.idem);
  const alasan = String(a.alasan ?? "").trim();
  const foto = String(a.foto_key ?? "").trim();
  if (!alasan) throw new Error("Alasan sengketa wajib diisi.");
  if (!foto) throw new Error("Foto bukti wajib diunggah untuk membuka sengketa.");
  if (!kunciFotoSah(foto, a.order_id, "sengketa")) {
    throw new Error("Foto sengketa tidak sah. Unggah lewat aplikasi untuk pesanan ini.");
  }

  try {
    return await jdb.$transaction(async (tx: JastipDb) => {
      const o = await tx.jastipOrder.findUniqueOrThrow({ where: { id: a.order_id } });
      const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: o.jastiper_id } });
      const pihak = o.pemesan_id === a.userId ? "pemesan" : profil.user_id === a.userId ? "jastiper" : null;
      if (!pihak) throw new Error("Hanya pemesan atau Jastiper pesanan ini yang bisa membuka sengketa.");

      // Kunci idempoten dapat ditebak/dipakai ulang; jangan mengembalikan data
      // sengketa sebelum kepemilikan pesanan diperiksa.
      const lama = await tx.jastipDispute.findFirst({ where: { order_id: o.id, idempotency_key: idem } });
      if (lama) return lama;

      // Idempotensi: sengketa yang sudah terbuka dikembalikan apa adanya (dobel klik dengan idem
      // berbeda tidak boleh error karena status sudah berubah menjadi "sengketa").
      const sudah = await tx.jastipDispute.findFirst({ where: { order_id: o.id, status: "terbuka" } });
      if (sudah) return sudah;

      if (!DARI_SENGKETA.includes(o.status)) throw new Error("Pesanan tidak dalam tahap yang bisa disengketakan.");
      if (o.payout_status === "dicairkan") throw new Error("Dana sudah dicairkan; sengketa tidak bisa dibuka.");

      await transisi(tx, o.id, o.status as never, STATUS.sengketa, pihak as Pelaku,
        { updated_at: new Date() }, { payout_status: { not: "dicairkan" } });
      await tx.jastipOrder.updateMany({
        where: { id: o.id }, data: { payout_status: "ditahan", updated_at: new Date() },
      });
      const d = await tx.jastipDispute.create({
        data: {
          order_id: o.id, pembuka_id: a.userId, alasan, foto_key: foto,
          status: "terbuka", idempotency_key: idem,
        },
      });
      await kabarPengurusJastip(tx, {
        kind: "sistem", title: "Sengketa Jastip dibuka — dana dibekukan",
        body: `${alasan} — order ${o.id}`, href: `/admin/jastip`,
      });
      await kabarJastip(tx, o.pemesan_id, {
        kind: "sistem", title: "Sengketa dibuka",
        body: "Pencairan dana dibekukan sampai ada putusan Admin Sengketa.", href: `/jastiper/${o.id}`,
      });
      return d;
    });
  } catch (e) {
    const sudah = await jdb.jastipDispute.findFirst({ where: { order_id: a.order_id, idempotency_key: idem } });
    if (sudah) {
      const o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: a.order_id } });
      const profil = await jdb.jastiperProfile.findUniqueOrThrow({ where: { id: o.jastiper_id } });
      if (o.pemesan_id !== a.userId && profil.user_id !== a.userId) {
        throw new Error("Hanya pemesan atau Jastiper pesanan ini yang bisa membuka sengketa.");
      }
      return sudah;
    }
    throw e;
  }
}

/** Putusan Admin Sengketa. CAS pada dispute 'terbuka' → putusan kedua ditolak (RC-07). */
export async function putusSengketa(a: {
  dispute_id: string;
  adminUserId: string;
  admin: boolean; // diisi requireAdminUp() di lapisan action
  keputusan: "sah" | "batal";
  pihak_bersalah: "pemesan" | "jastiper" | "tidak_ada";
  alasan: string;
  idem: string;
}): Promise<{ dispute: JastipDisputeRow; hasil: "sah" | "batal" }> {
  const idem = validIdem(a.idem);
  const alasan = String(a.alasan ?? "").trim();
  if (!a.admin) throw new Error("Hanya Admin Sengketa yang bisa memutus.");
  if (!alasan) throw new Error("Alasan putusan wajib dicatat.");

  return jdb.$transaction(async (tx: JastipDb) => {
    const d = await tx.jastipDispute.findUniqueOrThrow({ where: { id: a.dispute_id } });
    const o = await tx.jastipOrder.findUniqueOrThrow({ where: { id: d.order_id } });
    const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: o.jastiper_id } });
    if (o.pemesan_id === a.adminUserId || profil.user_id === a.adminUserId) {
      throw new Error("Admin Sengketa tidak boleh memutus pesanan miliknya sendiri.");
    }
    if (d.status !== "terbuka") {
      if (d.idempotency_key === idem) return { dispute: d, hasil: d.status as "sah" | "batal" };
      throw new Error("Sengketa sudah diputus.");
    }
    if (a.keputusan === "batal" && o.dana_ditahan > 0 && !modeSandbox()) {
      throw new Error("Refund sengketa ke metode pembayaran asli belum tersedia; dana tetap ditahan.");
    }
    const r = await tx.jastipDispute.updateMany({
      where: { id: d.id, status: "terbuka" },
      data: { status: a.keputusan, pihak_bersalah: a.pihak_bersalah, putus_oleh: a.adminUserId,
        putus_alasan: alasan, putus_at: new Date() },
    });
    if (r.count !== 1) throw new Error("Sengketa sudah diputus oleh pengurus lain.");
    const payout = await tx.jastipPayout.findUnique({ where: { order_id: o.id } });
    if (payout && payout.status !== "antri") {
      throw new Error("Status payout tidak cocok dengan sengketa; perlu pemeriksaan pengurus.");
    }

    if (a.keputusan === "sah") {
      // Peta transisi mengizinkan putusan sah langsung dari sengketa ke selesai.
      // Serah terima dianggap selesai oleh putusan; payout tetap lewat guard pencairan.ts.
      await transisi(tx, o.id, STATUS.sengketa, STATUS.selesai, "admin", { selesai_at: new Date() });
      await tx.jastipOrder.updateMany({
        where: { id: o.id }, data: { payout_status: payout ? "antri" : "belum", updated_at: new Date() },
      });
    } else {
      if (o.dana_ditahan > 0) {
        await kembalikanDana(tx, o.id, o.dana_ditahan, idem, `Putusan sengketa: ${alasan}`);
      }
      await transisi(tx, o.id, STATUS.sengketa, STATUS.batal_sengketa, "admin", { updated_at: new Date() });
      if (payout?.status === "antri") {
        await tx.jastipPayout.updateMany({ where: { id: payout.id, status: "antri" }, data: { status: "batal" } });
      }
      await tx.jastipOrder.updateMany({ where: { id: o.id }, data: { payout_status: "batal" } });
    }
    const isi = {
      kind: "sistem", title: a.keputusan === "sah" ? "Sengketa diputus: sah" : "Sengketa diputus: batal",
      body: alasan, href: `/jastiper/${o.id}`,
    };
    await kabarJastip(tx, o.pemesan_id, isi);
    await kabarJastip(tx, profil.user_id, isi);
    return { dispute: await tx.jastipDispute.findUniqueOrThrow({ where: { id: d.id } }), hasil: a.keputusan };
  });
}

/** Sengketa > E5 hari → Kabar ke Ketua (blocker; sandbox tidak mengirim otomatis). */
export async function eskalasiSengketa(): Promise<number> {
  if (modeSandbox()) return 0;
  const batas = new Date(Date.now() - angka("E5") * 86_400_000);
  const list = await jdb.jastipDispute.findMany({ where: { status: "terbuka", created_at: { lt: batas } } });
  for (const d of list) {
    if (d.eskalasi_at) continue;
    await jdb.jastipDispute.updateMany({ where: { id: d.id, eskalasi_at: null }, data: { eskalasi_at: new Date() } });
    await kabarKetuaJastip(jdb, {
      kind: "sistem", title: "Sengketa Jastip melampaui tenggat eskalasi",
      body: `Sengketa ${d.id} belum diputus.`, href: `/admin/jastip`,
    });
  }
  return list.length;
}
