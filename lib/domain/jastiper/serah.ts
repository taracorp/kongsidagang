import "server-only";
import { STATUS, angka, modeSandbox, validIdem } from "./aturan";
import { kunciFotoSah } from "./kunci-privat";
import { jdb, kabarJastip, type JastipDb, type JastipHandoverRow, type JastipOrderRow } from "./db";
import { transisi } from "./state";
import {
  catatBenarKodeSerah, catatSalahKodeSerah, cocokKodeTersimpan, hashKodeSerah,
  kodeSerahUntukKonfirmasi, sisaKunciKodeSerah, validasiKodeSerahBaru,
} from "./kode-serah";

// Serah terima: dua pihak (kode/resi sama) ATAU resi manual + auto-confirm (PRD §7.1).
// Satu konfirmasi TIDAK mencairkan dana; pencairan ada di pencairan.ts dan dicek sengketa.ts.

async function selesaikan(db: JastipDb, o: JastipOrderRow): Promise<"selesai" | "sudah"> {
  if (o.status === STATUS.selesai) return "sudah";
  await transisi(db, o.id, STATUS.menunggu_serah_terima, STATUS.selesai, "sistem", {
    selesai_at: new Date(), updated_at: new Date(),
  });
  await db.jastipHandover.updateMany({ where: { order_id: o.id }, data: { selesai_at: new Date() } });
  await kabarJastip(db, o.pemesan_id, {
    kind: "sistem", title: "Serah terima selesai",
    body: "Pesanan selesai. Pencairan ke Jastiper diproses setelah pemeriksaan sengketa.",
    href: `/jastiper/${o.id}`,
  });
  return "selesai";
}

async function catatKonfirmasi(
  tx: JastipDb, o: JastipOrderRow, h: JastipHandoverRow,
  field: "pemesan_konfirmasi_at" | "jastiper_konfirmasi_at",
  tambahan: Record<string, unknown> = {},
): Promise<"selesai" | "diterima" | "sudah"> {
  const r = await tx.jastipHandover.updateMany({
    where: { id: h.id, [field]: null },
    data: { [field]: new Date(), ...tambahan },
  });
  if (r.count !== 1) return "sudah";

  const baru = await tx.jastipHandover.findUniqueOrThrow({ where: { id: h.id } });
  const lengkap = baru.mode === "resi_manual"
    ? !!baru.pemesan_konfirmasi_at
    : !!baru.pemesan_konfirmasi_at && !!baru.jastiper_konfirmasi_at;
  if (!lengkap) return "diterima";
  return selesaikan(tx, await tx.jastipOrder.findUniqueOrThrow({ where: { id: o.id } }));
}

/** Jastiper menyiapkan konfirmasi dua pihak dengan kode unik/resi yang sama. */
export async function siapkanDuaPihak(
  orderId: string, jastiperUserId: string, kodeRaw: string, idemRaw: unknown, db: JastipDb = jdb,
) {
  const idem = validIdem(idemRaw);
  const kode = validasiKodeSerahBaru(kodeRaw);
  const o = await db.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
  const profil = await db.jastiperProfile.findUniqueOrThrow({ where: { user_id: jastiperUserId } });
  if (o.jastiper_id !== profil.id) throw new Error("Hanya Jastiper pemilik pesanan.");
  if (o.status !== STATUS.menunggu_serah_terima) throw new Error("Pesanan belum siap diserahkan.");
  const ada = await db.jastipHandover.findUnique({ where: { order_id: o.id } });
  if (ada) {
    if (ada.mode !== "dua_pihak") throw new Error("Serah terima pesanan ini memakai mode resi manual.");
    // Setelah salah satu pihak mengonfirmasi, kode tidak boleh diganti lagi.
    if (ada.selesai_at || ada.pemesan_konfirmasi_at || ada.jastiper_konfirmasi_at) return ada;
    if (!cocokKodeTersimpan(kode, ada.kode)) {
      throw new Error("Kode serah terima sudah disiapkan dan tidak bisa diganti.");
    }
    // Data lama yang masih plaintext di-upgrade sekali saat kode yang sama dikirim ulang.
    if (!ada.kode?.startsWith("scrypt$")) {
      return db.jastipHandover.update({
        where: { id: ada.id }, data: { kode: hashKodeSerah(kode) },
      });
    }
    return ada;
  }
  return db.jastipHandover.create({
    data: { order_id: o.id, mode: "dua_pihak", kode: hashKodeSerah(kode), idempotency_key: idem },
  });
}

/** Jastiper menginput resi + foto resi. Auto-confirm hanya bila E4 sudah diputus (sandbox: manual). */
export async function inputResi(
  orderId: string, jastiperUserId: string, resiRaw: string, fotoKeyRaw: string, idemRaw: unknown,
) {
  const idem = validIdem(idemRaw);
  const resi = String(resiRaw ?? "").trim();
  const foto = String(fotoKeyRaw ?? "").trim();
  if (!resi || !foto) throw new Error("Nomor resi dan foto resi wajib diisi.");
  if (!kunciFotoSah(foto, orderId, "resi")) {
    throw new Error("Foto resi tidak sah. Unggah lewat aplikasi untuk pesanan ini.");
  }
  const o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
  const profil = await jdb.jastiperProfile.findUniqueOrThrow({ where: { user_id: jastiperUserId } });
  if (o.jastiper_id !== profil.id) throw new Error("Hanya Jastiper pemilik pesanan.");
  if (o.status !== STATUS.menunggu_serah_terima) throw new Error("Pesanan belum siap diserahkan.");
  const ada = await jdb.jastipHandover.findUnique({ where: { order_id: o.id } });
  if (ada) return ada;
  const auto = modeSandbox() ? null : new Date(Date.now() + angka("E4") * 86_400_000);
  const h = await jdb.jastipHandover.create({
    data: { order_id: o.id, mode: "resi_manual", resi, resi_foto_key: foto, auto_confirm_at: auto, idempotency_key: idem },
  });
  await kabarJastip(jdb, o.pemesan_id, {
    kind: "sistem", title: "Resi pengiriman Jastip tersedia",
    body: `Nomor resi: ${resi}. Konfirmasi setelah barang diterima.`, href: `/jastiper/${o.id}`,
  });
  return h;
}

/**
 * Konfirmasi oleh pemesan atau Jastiper (RC-06).
 * Mode dua pihak: kedua pihak WAJIB mengirim kode yang sama; kode diverifikasi terhadap hash
 * (atau plaintext lama yang langsung di-upgrade). Mode resi manual: pemesan saja.
 */
export async function konfirmasiSerah(
  orderId: string, userId: string, kodeRaw: string, idemRaw: unknown, db: JastipDb = jdb,
): Promise<"selesai" | "diterima" | "sudah"> {
  validIdem(idemRaw);
  return db.$transaction(async (tx: JastipDb) => {
    const o = await tx.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (o.status !== STATUS.menunggu_serah_terima) return "sudah";
    const h = await tx.jastipHandover.findUnique({ where: { order_id: o.id } });
    if (!h) throw new Error("Serah terima belum disiapkan Jastiper.");
    const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: o.jastiper_id } });
    const field = o.pemesan_id === userId ? "pemesan_konfirmasi_at"
      : profil.user_id === userId ? "jastiper_konfirmasi_at" : null;
    if (!field) throw new Error("Hanya pemesan atau Jastiper pesanan ini yang bisa mengonfirmasi.");
    if (h[field]) return "sudah";

    if (h.mode === "resi_manual") {
      if (field !== "pemesan_konfirmasi_at") {
        throw new Error("Mode resi manual dikonfirmasi oleh pemesan.");
      }
      return catatKonfirmasi(tx, o, h, field);
    }
    if (h.mode !== "dua_pihak") throw new Error("Mode serah terima tidak dikenal.");

    const kode = kodeSerahUntukKonfirmasi(kodeRaw);
    if (!h.kode) throw new Error("Kode serah terima belum disiapkan Jastiper.");
    const sisa = sisaKunciKodeSerah(h.id);
    if (sisa > 0) {
      const menit = Math.max(1, Math.ceil(sisa / 60_000));
      throw new Error(`Terlalu banyak percobaan kode. Coba lagi dalam ${menit} menit.`);
    }
    if (!cocokKodeTersimpan(kode, h.kode)) {
      const c = catatSalahKodeSerah(h.id);
      throw new Error(c.terkunci
        ? "Kode serah terima salah terlalu banyak. Terkunci sementara."
        : "Kode serah terima tidak cocok.");
    }
    catatBenarKodeSerah(h.id);

    const tambahan: Record<string, unknown> = {};
    if (!h.kode.startsWith("scrypt$")) tambahan.kode = hashKodeSerah(kode);
    return catatKonfirmasi(tx, o, h, field, tambahan);
  });
}

/** Auto-confirm resi manual setelah tenggat E4 tanpa komplain (dijalankan pengurus/cron). */
export async function autoConfirmResi(orderId: string): Promise<boolean> {
  return jdb.$transaction(async (tx: JastipDb) => {
    const o = await tx.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
    const h = await tx.jastipHandover.findUnique({ where: { order_id: o.id } });
    if (!h || h.mode !== "resi_manual" || !h.auto_confirm_at || h.auto_confirm_at > new Date()) return false;
    if (o.status !== STATUS.menunggu_serah_terima) return false;
    const sengketa = await tx.jastipDispute.findFirst({ where: { order_id: o.id, status: "terbuka" } });
    if (sengketa) return false; // ada komplain → jangan auto-confirm
    await selesaikan(tx, o);
    return true;
  });
}
