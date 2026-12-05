import "server-only";
import { JENIS_LEDGER, type JenisLedger, modeSandbox } from "./aturan";
import type { JastipDb, JastipFundRow } from "./db";
import { saldoDariLedger } from "./ledger-murni";

// Ledger Dana Jastip — SATU-SATUNYA mutasi uang Jastip. Tidak ada satu pun akses ke
// wallet / balance / topup di file ini (AC-05). Semua nominal per pesanan, rupiah bulat.
// Aturan saldo ada di ledger-murni.ts supaya bisa diuji tanpa DB.

export { saldoDariLedger };

type Field = "dibayar" | "tambahan_dibayar" | "dana_ditahan";
type Counter = { field: Field; delta: number };

export type HasilLedger = { baru: boolean; row: JastipFundRow };

/** Tulis mutasi ledger. Idempoten: kunci unik (order_id, kind, idempotency_key) di DB. */
export async function tulisLedger(
  db: JastipDb,
  a: {
    order_id: string;
    kind: JenisLedger;
    amount: number;
    idempotency_key: string;
    note?: string | null;
    sumber?: string;
  },
): Promise<HasilLedger> {
  if (!Number.isInteger(a.amount) || a.amount <= 0) throw new Error("Nominal Dana Jastip tidak valid.");
  const where = { order_id: a.order_id, kind: a.kind, idempotency_key: a.idempotency_key };
  const ada = await db.jastipFundTransaction.findFirst({ where });
  if (ada) return { baru: false, row: ada };
  try {
    const row = await db.jastipFundTransaction.create({
      data: {
        order_id: a.order_id,
        kind: a.kind,
        amount: a.amount,
        idempotency_key: a.idempotency_key,
        note: a.note ?? null,
        sumber: a.sumber ?? (modeSandbox() ? "sandbox" : "doku"),
      },
    });
    return { baru: true, row };
  } catch (e) {
    // Dua aksi bersamaan: yang kalah kena constraint unik. Baca lagi supaya retry jadi no-op.
    const sudah = await db.jastipFundTransaction.findFirst({ where });
    if (sudah) return { baru: false, row: sudah };
    throw e;
  }
}

async function gerak(
  db: JastipDb,
  a: { order_id: string; kind: JenisLedger; amount: number; idem: string; note: string; counters: Counter[] },
): Promise<boolean> {
  const l = await tulisLedger(db, {
    order_id: a.order_id, kind: a.kind, amount: a.amount, idempotency_key: a.idem, note: a.note,
  });
  if (!l.baru) return false;
  for (const c of a.counters) {
    await db.jastipOrder.updateMany({
      where: { id: a.order_id },
      data: { [c.field]: { increment: c.delta }, updated_at: new Date() },
    });
  }
  return true;
}

/** total masuk − keluar = dana yang masih ditahan. Dipakai assertion RC. */

export async function saldoDanaJastip(db: JastipDb, orderId: string): Promise<number> {
  const rows = await db.jastipFundTransaction.findMany({ where: { order_id: orderId } });
  return saldoDariLedger(rows);
}

/** Pembayaran Dana Jastip lunas → dana ditahan. Dipanggil dari event pembayaran yang idempoten. */
export async function terimaDana(
  db: JastipDb, orderId: string, amount: number, idem: string,
): Promise<boolean> {
  const baru = await gerak(db, {
    order_id: orderId, kind: JENIS_LEDGER.masuk, amount, idem,
    note: "Dana Jastip diterima", counters: [
      { field: "dibayar", delta: amount },
      { field: "dana_ditahan", delta: amount },
    ],
  });
  if (baru) {
    await tulisLedger(db, {
      order_id: orderId, kind: JENIS_LEDGER.ditahan, amount, idempotency_key: idem,
      note: "Dana Jastip ditahan sampai serah terima",
    });
  }
  return baru;
}

/** Pembayaran tambahan harga naik (idempotency key SAMA dengan pesanan, PRD §5.2). */
export async function terimaTambahan(
  db: JastipDb, orderId: string, amount: number, idem: string,
): Promise<boolean> {
  const baru = await gerak(db, {
    order_id: orderId, kind: JENIS_LEDGER.tambahan, amount, idem,
    note: "Pembayaran tambahan harga naik", counters: [
      { field: "tambahan_dibayar", delta: amount },
      { field: "dana_ditahan", delta: amount },
    ],
  });
  if (baru) {
    await tulisLedger(db, {
      order_id: orderId, kind: JENIS_LEDGER.ditahan, amount, idempotency_key: idem,
      note: "Tambahan ditahan",
    });
  }
  return baru;
}

/** Refund penuh / sebagian, satu tindakan atomik (dipanggil dari penawaran.ts). */
export async function kembalikanDana(
  db: JastipDb, orderId: string, amount: number, idem: string, note: string,
  kind: JenisLedger = JENIS_LEDGER.dikembalikan,
): Promise<boolean> {
  if (!modeSandbox()) {
    throw new Error("Ledger refund uang nyata menunggu bukti penyedia dan rekonsiliasi penerima.");
  }
  return gerak(db, {
    order_id: orderId, kind, amount, idem, note, counters: [{ field: "dana_ditahan", delta: -amount }],
  });
}

/** Pencairan ke Jastiper: dana keluar dari hold. Satu payout per order dijamin DB. */
export async function cairkanDana(
  db: JastipDb, orderId: string, amount: number, idem: string,
): Promise<boolean> {
  return gerak(db, {
    order_id: orderId, kind: JENIS_LEDGER.dicairkan, amount, idem,
    note: "Pencairan Dana Jastip ke Jastiper", counters: [{ field: "dana_ditahan", delta: -amount }],
  });
}

/**
 * Lepas hold untuk biaya yang BUKAN hak mitra. Dipakai saat menutup pencairan:
 * Biaya Layanan (+PPN) menjadi hak Kongsi dan biaya transfer (D5) ditanggung mitra.
 * Keduanya mengurangi hold, tetapi tidak dicatat sebagai "dicairkan ke mitra".
 */
async function potongHoldBiaya(
  db: JastipDb, orderId: string, kind: JenisLedger, amount: number, idem: string, note: string,
): Promise<boolean> {
  if (amount === 0) return false;
  if (!Number.isInteger(amount) || amount < 0) throw new Error("Nominal potongan hold tidak valid.");
  return gerak(db, {
    order_id: orderId, kind, amount, idem, note,
    counters: [{ field: "dana_ditahan", delta: -amount }],
  });
}

/** Biaya Layanan (+PPN) = pendapatan Kongsi; bukan dana yang ditransfer ke mitra. */
export async function potongBiayaLayanan(
  db: JastipDb, orderId: string, amount: number, idem: string,
): Promise<boolean> {
  return potongHoldBiaya(
    db, orderId, JENIS_LEDGER.biaya_layanan, amount, idem,
    "Biaya Layanan Kongsi (+PPN) dari Dana Jastip",
  );
}

/** D5: biaya transfer pencairan ditanggung mitra; dicatat sebagai biaya, bukan pencairan mitra. */
export async function potongBiayaTransfer(
  db: JastipDb, orderId: string, amount: number, idem: string,
): Promise<boolean> {
  return potongHoldBiaya(
    db, orderId, JENIS_LEDGER.biaya_transfer, amount, idem,
    "Biaya transfer pencairan (D5) ditanggung mitra",
  );
}
