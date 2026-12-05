import "server-only";
import { bolehTransisi, STATUS, type Pelaku, type StatusOrder } from "./aturan";
import { jdb, type JastipDb, type JastipOrderRow } from "./db";

// Transisi memakai compare-and-set (UPDATE … WHERE id=? AND status=?). Bila dua aksi bersamaan,
// hanya satu yang count=1; yang lain melempar dan transaksinya di-rollback (RC-03, RC-04, RC-08).

export async function transisi(
  db: JastipDb,
  orderId: string,
  dari: StatusOrder,
  ke: StatusOrder,
  pelaku: Pelaku,
  data: Record<string, unknown> = {},
  syarat: Record<string, unknown> = {},
): Promise<JastipOrderRow> {
  if (!bolehTransisi(dari, ke, pelaku)) {
    throw new Error(`Transisi ${dari} → ${ke} oleh ${pelaku} tidak diizinkan.`);
  }
  const r = await db.jastipOrder.updateMany({
    where: { ...syarat, id: orderId, status: dari },
    data: { ...data, status: ke, updated_at: new Date() },
  });
  if (r.count !== 1) throw new Error("Status pesanan berubah saat aksi dijalankan. Coba lagi.");
  const o = await db.jastipOrder.findUnique({ where: { id: orderId } });
  if (!o) throw new Error("Pesanan tidak ditemukan.");
  return o;
}

/** Transisi dari salah satu status awal (dipakai refund satu tindakan). */
export async function transisiDariBanyak(
  db: JastipDb,
  orderId: string,
  dari: readonly StatusOrder[],
  ke: StatusOrder,
  pelaku: Pelaku,
  data: Record<string, unknown> = {},
): Promise<JastipOrderRow | null> {
  const cocok = dari.filter((s) => bolehTransisi(s, ke, pelaku));
  if (!cocok.length) throw new Error(`Transisi ke ${ke} oleh ${pelaku} tidak diizinkan dari status mana pun.`);
  const r = await db.jastipOrder.updateMany({
    where: { id: orderId, status: { in: cocok } },
    data: { ...data, status: ke, updated_at: new Date() },
  });
  if (r.count === 0) return null; // sudah berpindah / idempoten
  const o = await db.jastipOrder.findUnique({ where: { id: orderId } });
  if (!o) throw new Error("Pesanan tidak ditemukan.");
  return o;
}

export async function ambilOrder(db: JastipDb, orderId: string): Promise<JastipOrderRow> {
  const o = await db.jastipOrder.findUnique({ where: { id: orderId } });
  if (!o) throw new Error("Pesanan Jastip tidak ditemukan.");
  return o;
}

export function statusTerminal(s: string): boolean {
  return s === STATUS.selesai || s === STATUS.batal_refund || s === STATUS.batal_sengketa;
}

export { jdb };
