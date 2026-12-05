// Uji HTTP notifikasi DOKU untuk Jastiper pada dev server:
//   - tanda tangan WAJIB (tanpa / salah / body diubah → 401)
//   - nominal invoice divalidasi server (kurang → ditolak, dana tidak berubah)
//   - idempotensi replay request-id (tidak menggandakan dana)
//   - route checkout/status menolak tanpa sesi
//
// Prasyarat: dev server :3020 dengan DOKU_CLIENT_ID/DOKU_SECRET_KEY uji yang SAMA.
//   DOKU_CLIENT_ID=uji-client DOKU_SECRET_KEY=uji-secret DOKU_MOCK=false npm run dev
// Jalankan:
//   npx tsx --conditions=react-server scripts/uji/jastiper/doku-http.ts
//
// TIDAK ada uang nyata: notifikasi ditandatangani dengan secret uji.

import { config } from "dotenv";
// Nilai uji HARUS sama dengan env dev server. Set sebelum dotenv agar .env.local (kredensial asli)
// tidak menimpanya; beri DOKU_HTTP_CLIENT_ID/SECRET bila server memakai nilai lain.
process.env.DOKU_CLIENT_ID = process.env.DOKU_HTTP_CLIENT_ID ?? "uji-client";
process.env.DOKU_SECRET_KEY = process.env.DOKU_HTTP_SECRET_KEY ?? "uji-secret";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";
process.env.DOKU_MOCK = "true";
delete process.env.JASTIPER_GATE_DITANDATANGANI;

const BASE = process.env.DOKU_HTTP_BASE ?? "http://localhost:3020";
const CLIENT = process.env.DOKU_CLIENT_ID;
const SECRET = process.env.DOKU_SECRET_KEY;

const ids = ["uji-doku-p1", "uji-doku-j1", "uji-doku-admin"];
const [P1, J1, ADM] = ids;
const pre = "uji-doku-";

let gagal = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) gagal++; };

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  const T = await import("@/lib/domain/jastiper/tagihan");
  const { tandaTangan, stempelWaktu } = await import("@/lib/payment/doku");

  async function bersih() {
    const orders = await jdb.jastipOrder.findMany({ where: { pemesan_id: P1 } });
    for (const o of orders) {
      await jdb.jastipProofAccess.deleteMany({ where: { proof: { order_id: o.id } } });
      await jdb.jastipProof.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipDispute.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipHandover.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentEvent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPayout.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipOrder.deleteMany({ where: { id: o.id } });
    }
    await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: { in: ids } } });
    await jdb.jastiperProfile.deleteMany({ where: { user_id: J1 } });
    await jdb.staffRole.deleteMany({ where: { user_id: ADM } });
    await jdb.user.deleteMany({ where: { id: { in: ids } } });
  }

  await bersih();
  for (const id of ids) await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
  await jdb.staffRole.create({ data: { user_id: ADM, role: "admin" } });
  await jdb.jastiperProfile.create({ data: { user_id: J1, status: "aktif" } });

  try {
    const offer = await J.buatOpenJastip(J1, {
      judul: "Barang uji DOKU HTTP", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 120_000, jasa_jastiper: 15_000 },
    });
    const { order } = await J.terimaPenawaran(P1, offer.id, `${pre}o1`);
    const tagihan = await T.buatTagihanJastip({
      orderId: order.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS",
    });

    const kirim = async (body: unknown, opt: {
      client?: string; requestId?: string; rusak?: boolean; tanpaTanda?: boolean;
    } = {}) => {
      const raw = JSON.stringify(body);
      const requestId = opt.requestId ?? `${pre}req-1`;
      const timestamp = stempelWaktu();
      const signature = tandaTangan(SECRET, {
        clientId: opt.client ?? CLIENT, requestId, timestamp, target: "/api/doku/notifikasi",
      }, opt.rusak ? raw + " " : raw);
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Request-Id": requestId,
        "Request-Timestamp": timestamp,
      };
      if (!opt.tanpaTanda) {
        headers["Client-Id"] = opt.client ?? CLIENT;
        headers.Signature = signature;
      }
      const res = await fetch(`${BASE}/api/doku/notifikasi`, { method: "POST", headers, body: raw });
      return { status: res.status, json: await res.json().catch(() => null) };
    };

    const notif = (status: string, amount: number, invoice = tagihan.invoice) => ({
      order: { invoice_number: invoice, amount },
      transaction: { status },
      channel: { id: "QRIS" },
    });

    // ---------- tanda tangan ----------
    const tanpa = await kirim(notif("SUCCESS", tagihan.bruto), { tanpaTanda: true });
    ok(tanpa.status === 401, `tanpa tanda tangan → ${tanpa.status} (harus 401)`);

    const clientSalah = await kirim(notif("SUCCESS", tagihan.bruto), { client: "bukan-client" });
    ok(clientSalah.status === 401, `client-id salah → ${clientSalah.status} (harus 401)`);

    const dirusak = await kirim(notif("SUCCESS", tagihan.bruto), { rusak: true });
    ok(dirusak.status === 401, `body diubah setelah ditandatangani → ${dirusak.status} (harus 401)`);

    // ---------- nominal ----------
    const kurang = await kirim(notif("SUCCESS", tagihan.bruto - 5_000), { requestId: `${pre}req-kurang` });
    let o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(kurang.status === 200, "notifikasi bertanda tangan diterima (200)");
    ok(o.dibayar === 0 && o.status === J.STATUS.menunggu_pembayaran, "nominal kurang: dana TIDAK bertambah");
    const evtKurang = await jdb.jastipPaymentEvent.findUnique({ where: { external_id: `${pre}req-kurang` } });
    ok(evtKurang?.status === "ditolak", "nominal kurang tercatat ditolak");

    // ---------- lunas ----------
    const lunas = await kirim(notif("SUCCESS", tagihan.bruto), { requestId: `${pre}req-lunas` });
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(lunas.status === 200, "notifikasi lunas 200");
    ok(o.status === J.STATUS.menunggu_pembelian && o.dibayar === offer.total, "lunas: status & dana benar");

    // ---------- replay ----------
    const ledgerAwal = await jdb.jastipFundTransaction.count({ where: { order_id: order.id } });
    const ulang = await kirim(notif("SUCCESS", tagihan.bruto), { requestId: `${pre}req-lunas` });
    o = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    const ledgerAkhir = await jdb.jastipFundTransaction.count({ where: { order_id: order.id } });
    ok(ulang.status === 200, "replay request-id 200");
    ok(o.dibayar === offer.total && ledgerAkhir === ledgerAwal, "replay tidak menggandakan dana/ledger");

    // ---------- invoice percobaan A2 ----------
    const offerUlang = await J.buatOpenJastip(J1, {
      judul: "Barang uji retry DOKU", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 80_000, jasa_jastiper: 10_000 },
    });
    const { order: orderUlang } = await J.terimaPenawaran(P1, offerUlang.id, `${pre}o2`);
    const a1 = await T.buatTagihanJastip({ orderId: orderUlang.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" });
    const gagalA1 = await kirim(notif("FAILED", a1.bruto, a1.invoice), { requestId: `${pre}req-a1-gagal` });
    ok(gagalA1.status === 200, "notifikasi FAILED A1 diterima");
    const a2 = await T.buatTagihanJastip({ orderId: orderUlang.id, jenis: "pokok", pemesanUserId: P1, metode: "QRIS" });
    ok(a2.invoice === `${orderUlang.invoice}-A2`, "checkout ulang menghasilkan invoice A2");
    const lunasA2 = await kirim(notif("SUCCESS", a2.bruto, a2.invoice), { requestId: `${pre}req-a2-lunas` });
    ok(lunasA2.status === 200, "notifikasi lunas A2 diterima");
    const terlambatA1 = await kirim(notif("SUCCESS", a1.bruto, a1.invoice), { requestId: `${pre}req-a1-terlambat` });
    const akhirUlang = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: orderUlang.id } });
    ok(terlambatA1.status === 200 && terlambatA1.json?.hasil !== "lunas", "SUCCESS terlambat A1 ditolak");
    ok(akhirUlang.dibayar === a2.neto && akhirUlang.dana_ditahan === a2.neto,
      "A2 mengkredit neto hanya sekali");

    // ---------- route butuh sesi ----------
    const checkout = await fetch(`${BASE}/api/jastiper/payment/checkout`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: order.id, jenis: "pokok" }),
    });
    ok(checkout.status === 401, `checkout tanpa sesi → ${checkout.status} (harus 401)`);

    const status = await fetch(`${BASE}/api/jastiper/payment/status?invoice=${encodeURIComponent(order.invoice)}`);
    ok(status.status === 401, `status tanpa sesi → ${status.status} (harus 401)`);
  } finally {
    await bersih();
  }

  console.log(gagal ? `\n${gagal} uji gagal.` : "\nSemua uji HTTP notifikasi DOKU lulus.");
  if (gagal) process.exit(1);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
