import "server-only";
import { STATUS, validIdem } from "./aturan";
import { jdb, kabarJastip, type JastipDb, type JastipProofRow } from "./db";
import { bersihkanMetadata, capturedAtServer } from "./privasi";
import { transisi } from "./state";

// Bukti Beli (PRD §6): kamera + metadata, EXIF dibuang, lat/long DILARANG, captured_at = waktu server.
// Storage privat; akses dicatat. Tidak ada tombol "bagikan ke publik" di MVP.
// Pemrosesan metadata ada di privasi.ts (murni) supaya bisa diuji tanpa DB.

export async function simpanBukti(a: {
  order_id: string;
  jastiperUserId: string;
  storage_key: string;
  hash_file: string;
  exif_dibuang: boolean;
  kota?: string | null;
  provinsi?: string | null;
  idem: string;
  pelaku?: "jastiper" | "admin";
}): Promise<{ status: "baru" | "sudah"; proof: JastipProofRow }> {
  const bersih = bersihkanMetadata({
    hash_file: a.hash_file, exif_dibuang: a.exif_dibuang,
    kota: a.kota, provinsi: a.provinsi,
  });
  if (!String(a.storage_key ?? "").trim()) throw new Error("Bukti Beli wajib disimpan di storage privat.");
  const idem = validIdem(a.idem);
  const pelaku = a.pelaku ?? "jastiper";

  return jdb.$transaction(async (tx: JastipDb) => {
    const order = await tx.jastipOrder.findUniqueOrThrow({ where: { id: a.order_id } });
    const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { user_id: a.jastiperUserId } });
    if (order.jastiper_id !== profil.id) throw new Error("Hanya Jastiper pemilik pesanan yang bisa mengunggah bukti.");
    const sama = await tx.jastipProof.findFirst({ where: { order_id: order.id, hash_file: bersih.hash_file } });
    if (sama) return { status: "sudah" as const, proof: sama };

    const dari = order.status === STATUS.sedang_membeli ? STATUS.sedang_membeli
      : order.status === STATUS.bukti_terlambat && pelaku === "admin" ? STATUS.bukti_terlambat : null;
    if (!dari) throw new Error("Bukti Beli hanya bisa diunggah saat sedang membeli (atau oleh admin saat terlambat).");

    await tx.jastipProof.updateMany({ where: { order_id: order.id, status: "aktif" }, data: { status: "diganti" } });
    const proof = await tx.jastipProof.create({
      data: {
        order_id: order.id, offer_version: order.offer_version, jastiper_id: profil.id,
        storage_key: a.storage_key, hash_file: bersih.hash_file,
        captured_at: capturedAtServer(), // waktu SERVER, bukan EXIF kamera
        kota: bersih.kota, provinsi: bersih.provinsi, exif_dibuang: true, status: "aktif",
        idempotency_key: idem,
      },
    });
    await transisi(tx, order.id, dari, STATUS.menunggu_serah_terima, pelaku, {
      bukti_at: new Date(), updated_at: new Date(),
    });
    await kabarJastip(tx, order.pemesan_id, {
      kind: "sistem", title: "Bukti Beli tersedia (privat)",
      body: "Bukti privat — belum dipublikasikan. Silakan lanjut serah terima.",
      href: `/jastiper/${order.id}`,
    });
    return { status: "baru" as const, proof };
  });
}

/** Lewat tenggat bukti → status bukti_terlambat untuk eskalasi Admin Sengketa (AC-11). */
export async function tandaiBuktiTerlambat(orderId: string): Promise<boolean> {
  return jdb.$transaction(async (tx: JastipDb) => {
    const o = await tx.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (o.status !== STATUS.sedang_membeli || !o.bukti_due_at || o.bukti_due_at > new Date()) return false;
    await transisi(tx, o.id, STATUS.sedang_membeli, STATUS.bukti_terlambat, "sistem", { updated_at: new Date() });
    await kabarJastip(tx, o.pemesan_id, {
      kind: "sistem", title: "Bukti Beli terlambat",
      body: "Pesanan masuk pemeriksaan Admin Sengketa.", href: `/jastiper/${o.id}`,
    });
    return true;
  });
}

/** Akses privat + audit (siapa, kapan, order mana). Diakses oleh route handler, bukan CDN publik. */
export async function aksesBukti(proofId: string, userId: string, peran: "admin" | "biasa"): Promise<JastipProofRow | null> {
  return jdb.$transaction(async (tx: JastipDb) => {
    const p = await tx.jastipProof.findUnique({ where: { id: proofId } });
    if (!p || p.status !== "aktif") return null;
    const order = await tx.jastipOrder.findUniqueOrThrow({ where: { id: p.order_id } });
    const profil = await tx.jastiperProfile.findUnique({ where: { id: p.jastiper_id } });
    const boleh = peran === "admin" || order.pemesan_id === userId || profil?.user_id === userId;
    if (!boleh) return null;
    await tx.jastipProofAccess.create({ data: { proof_id: p.id, user_id: userId } });
    return p;
  });
}
