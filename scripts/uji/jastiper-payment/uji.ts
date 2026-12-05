// Kumpulan uji sandbox pembayaran Jastiper (tanpa DB/jaringan/secret):
//   npx tsx --conditions=react-server scripts/uji/jastiper-payment/semua.ts
// Menguji idempotensi webhook, dobel klik, dan race per PRD §10 / AC-19, AC-20.
import { readFileSync } from "node:fs";
import {
  ERR,
  ajukanPencairan,
  ajukanPerubahanHarga,
  buatOrderJastip,
  bukaSengketa,
  lihatOrderJastip,
  mulaiPembelian,
  prosesGagalTagihan,
  prosesLunasTagihan,
  putusSengketa,
  resetSandboxJastip,
  ringkasanDanaJastip,
  selesaikanSerahTerima,
  setujuPerubahanHarga,
  tandaiMenungguSerahTerima,
  tandaiStokHabisAtauRefund,
  tagihJastip,
  tolakPerubahanHarga,
} from "@/lib/domain/jastiper-pembayaran";
import {
  PENANDA_SANDBOX,
  TOKEN_WEBHOOK_UJI,
  cekTagihanSandbox,
  daftarTagihanSandbox,
  prosesWebhookUji,
  type StatusTagihanJastip,
} from "@/lib/payment/jastiper-sandbox";

let gagal = 0;
export function ok(c: boolean, m: string): void {
  console.log(c ? "✓" : "✗", m);
  if (!c) gagal++;
}
export function jumlahGagal(): number {
  return gagal;
}

function webhook(i: { externalId: string; invoice: string; status: StatusTagihanJastip; amount: number; token?: string | null }) {
  return prosesWebhookUji(i, async (t, st, channel) => {
    if (st === "SUCCESS") return prosesLunasTagihan(t.invoice, t.amount, channel);
    if (st === "FAILED" || st === "EXPIRED") {
      await prosesGagalTagihan(t.invoice, st);
      return "sudah";
    }
    return "sudah";
  });
}

function siap(orderId: string, total: number) {
  buatOrderJastip({ orderId, pemesanId: "pemesan-uji", jastiperId: "jastiper-uji", totalDana: total });
  return tagihJastip({ orderId, jenis: "pokok", idempotencyKey: `pokok-${orderId}` });
}

async function lunasiPokok(orderId: string, total: number, externalId = `lunas-${orderId}`) {
  const t = siap(orderId, total);
  ok((await webhook({ externalId, invoice: t.invoice, status: "SUCCESS", amount: total, token: TOKEN_WEBHOOK_UJI })) === "diproses", `${orderId}: webhook lunas diproses`);
  return t;
}

export async function ujiIdempotensi(): Promise<void> {
  console.log("\n[1] Idempotensi webhook (RC-02 / AC-20)");
  resetSandboxJastip();
  const t = siap("RC02", 150_000);

  ok((await webhook({ externalId: "evt-rc02-a", invoice: t.invoice, status: "SUCCESS", amount: 150_000, token: TOKEN_WEBHOOK_UJI })) === "diproses", "notifikasi pertama diproses");
  ok((await webhook({ externalId: "evt-rc02-a", invoice: t.invoice, status: "SUCCESS", amount: 150_000, token: TOKEN_WEBHOOK_UJI })) === "duplikat", "replay external_id yang sama diabaikan");

  const [a, b] = await Promise.all([
    webhook({ externalId: "evt-rc02-b", invoice: t.invoice, status: "SUCCESS", amount: 150_000, token: TOKEN_WEBHOOK_UJI }),
    webhook({ externalId: "evt-rc02-b", invoice: t.invoice, status: "SUCCESS", amount: 150_000, token: TOKEN_WEBHOOK_UJI }),
  ]);
  ok(a !== "ditolak" && b !== "ditolak", "dua webhook bersamaan diterima");
  const r = ringkasanDanaJastip("RC02")!;
  ok(r.totalMasuk === 150_000 && r.jumlahLedger === 1, "satu ledger Rp150.000, tidak terouble");
  ok(r.danaDitahan === 150_000 && r.status === "menunggu_pembelian", "dana ditahan, status menunggu_pembelian");
  ok(r.selisih === 0, "masuk − keluar − ditahan = 0");

  ok((await webhook({ externalId: "evt-token", invoice: t.invoice, status: "SUCCESS", amount: 150_000, token: "salah" })) === "ditolak", "token uji salah ditolak");
  ok((await webhook({ externalId: "evt-nominal", invoice: t.invoice, status: "SUCCESS", amount: 999_999, token: TOKEN_WEBHOOK_UJI })) === "ditolak", "nominal tidak cocok ditolak");
  ok(ringkasanDanaJastip("RC02")!.jumlahLedger === 1, "penolakan tidak menambah ledger");

  const t2 = siap("GAGAL", 50_000);
  ok((await webhook({ externalId: "evt-gagal", invoice: t2.invoice, status: "FAILED", amount: 50_000, token: TOKEN_WEBHOOK_UJI })) === "diproses", "webhook gagal diproses");
  const r2 = ringkasanDanaJastip("GAGAL")!;
  ok(r2.totalMasuk === 0 && r2.danaDitahan === 0 && r2.jumlahLedger === 0, "gagal: tidak ada dana yang ditahan");
}

export async function ujiDobelKlik(): Promise<void> {
  console.log("\n[2] Dobel klik (idempotency_key yang sama)");
  resetSandboxJastip();
  buatOrderJastip({ orderId: "DBL1", pemesanId: "p-uji", jastiperId: "j-uji", totalDana: 99_000 });

  const [x, y] = await Promise.all([
    Promise.resolve(tagihJastip({ orderId: "DBL1", jenis: "pokok", idempotencyKey: "klik-pokok" })),
    Promise.resolve(tagihJastip({ orderId: "DBL1", jenis: "pokok", idempotencyKey: "klik-pokok" })),
  ]);
  ok(x.invoice === y.invoice && daftarTagihanSandbox().length === 1, "tagih dobel klik → satu invoice");

  // Dua konfirmasi lunas dengan external_id berbeda tapi invoice sama: kunci aksi invoice yang menahan.
  const [w1, w2] = await Promise.all([
    webhook({ externalId: "evt-dbl-1", invoice: x.invoice, status: "SUCCESS", amount: 99_000, token: TOKEN_WEBHOOK_UJI }),
    webhook({ externalId: "evt-dbl-2", invoice: x.invoice, status: "SUCCESS", amount: 99_000, token: TOKEN_WEBHOOK_UJI }),
  ]);
  ok(w1 === "diproses" && w2 === "diproses", "dua external_id unik diproses webhook");
  ok(ringkasanDanaJastip("DBL1")!.jumlahLedger === 1, "tetap satu ledger Dana Jastip masuk");

  const [m1, m2] = await Promise.all([
    mulaiPembelian({ orderId: "DBL1", idempotencyKey: "membeli-1" }),
    mulaiPembelian({ orderId: "DBL1", idempotencyKey: "membeli-1" }),
  ]);
  ok([m1, m2].includes("membeli") && [m1, m2].includes("sudah"), "mulai beli dobel klik → satu transisi");
  ok(lihatOrderJastip("DBL1")!.status === "sedang_membeli", "status sedang_membeli");

  await tandaiMenungguSerahTerima({ orderId: "DBL1", idempotencyKey: "serah-1" });
  await selesaikanSerahTerima({
    orderId: "DBL1",
    idempotencyKey: "selesai-1",
    konfirmasiPemesan: true,
    konfirmasiJastiper: true,
  });
  const [p1, p2] = await Promise.all([
    ajukanPencairan({ orderId: "DBL1", rekening: "REK-UJI", idempotencyKey: "payout-1" }),
    ajukanPencairan({ orderId: "DBL1", rekening: "REK-UJI", idempotencyKey: "payout-1" }),
  ]);
  ok([p1.hasil, p2.hasil].includes("dicairkan") && [p1.hasil, p2.hasil].includes("sudah"), "payout dobel klik → satu pencairan");
  ok(ringkasanDanaJastip("DBL1")!.totalDicairkan === 99_000, "hanya satu ledger dicairkan Rp99.000");

  let duaKunciDitolak = false;
  try {
    await ajukanPencairan({ orderId: "DBL1", rekening: "REK-UJI", idempotencyKey: "payout-lain" });
  } catch (e) {
    duaKunciDitolak = (e as Error).message === ERR.PAYOUT_GANDA;
  }
  ok(duaKunciDitolak, "payout kedua dengan kunci berbeda ditolak");
}

async function siapHargaNaik(orderId: string, pokok: number, baru: number) {
  await lunasiPokok(orderId, pokok);
  await ajukanPerubahanHarga({ orderId, totalBaru: baru, alasan: "harga event naik", idempotencyKey: `naik-${orderId}` });
  await setujuPerubahanHarga({ orderId, idempotencyKey: `setuju-${orderId}` });
  return tagihJastip({ orderId, jenis: "tambahan", idempotencyKey: `tambah-${orderId}` });
}

export async function ujiRace(): Promise<void> {
  console.log("\n[3] Race condition (RC-04, RC-06, RC-07, RC-08)");

  // RC-04 — stok habis vs pembayaran tambahan.
  resetSandboxJastip();
  const tambah = await siapHargaNaik("RC04", 100_000, 130_000);
  await Promise.allSettled([
    tandaiStokHabisAtauRefund({ orderId: "RC04", alasan: "stok habis", idempotencyKey: "stok-rc04" }),
    webhook({ externalId: "evt-rc04", invoice: tambah.invoice, status: "SUCCESS", amount: 30_000, token: TOKEN_WEBHOOK_UJI }),
  ]);
  const r4 = ringkasanDanaJastip("RC04")!;
  ok(r4.selisih === 0 && r4.danaDitahan === 0, "RC-04: dana konsisten, tidak ada dana ganda");
  ok(r4.status === "batal_refund", "RC-04: refund menang/ menyusul, pesanan batal");

  // Gerbang harga naik: sebelum tambahan lunas, mulai beli ditolak.
  resetSandboxJastip();
  await lunasiPokok("GATE", 80_000);
  await ajukanPerubahanHarga({ orderId: "GATE", totalBaru: 110_000, alasan: "naik", idempotencyKey: "naik-gate" });
  await setujuPerubahanHarga({ orderId: "GATE", idempotencyKey: "setuju-gate" });
  let gateDitolak = false;
  try {
    await mulaiPembelian({ orderId: "GATE", idempotencyKey: "membeli-gate" });
  } catch (e) {
    gateDitolak = (e as Error).message === ERR.HARGA_BELUM_LUNAS;
  }
  ok(gateDitolak, "beli sebelum tambahan lunas ditolak (AC-08/09)");
  await tolakPerubahanHarga({ orderId: "GATE", idempotencyKey: "tolak-gate" });
  ok(ringkasanDanaJastip("GATE")!.selisih === 0, "tolak harga → refund penuh, selisih nol");

  // RC-06 — sengketa membekukan payout.
  resetSandboxJastip();
  await lunasiPokok("RC06", 120_000);
  await mulaiPembelian({ orderId: "RC06", idempotencyKey: "membeli-rc06" });
  await tandaiMenungguSerahTerima({ orderId: "RC06", idempotencyKey: "serah-rc06" });
  await selesaikanSerahTerima({ orderId: "RC06", idempotencyKey: "selesai-rc06", konfirmasiPemesan: true, konfirmasiJastiper: true });
  ok((await bukaSengketa({ orderId: "RC06", idempotencyKey: "sengketa-rc06", fotoBukti: true })) === "ditahan", "sengketa membuka hold payout");
  let payoutDitahan = false;
  try {
    await ajukanPencairan({ orderId: "RC06", rekening: "REK-UJI", idempotencyKey: "payout-rc06" });
  } catch (e) {
    payoutDitahan = (e as Error).message === ERR.PAYOUT_DITAHAN;
  }
  ok(payoutDitahan, "payout ditolak saat sengketa aktif (AC-16)");
  ok(ringkasanDanaJastip("RC06")!.danaDitahan === 120_000, "dana tetap ditahan saat sengketa");

  // RC-07 — putusan dua kali + payout sekali.
  ok((await putusSengketa({
    orderId: "RC06", adminId: "admin-sengketa", putusan: "sah", pihakBersalah: "jastiper-uji",
    alasan: "bukti sah", fotoBukti: true, idempotencyKey: "putus-rc06",
  })) === "sah", "putusan sah diterima");
  ok((await putusSengketa({
    orderId: "RC06", adminId: "admin-sengketa", putusan: "batal", pihakBersalah: "pemesan-uji",
    alasan: "putusan ulang", fotoBukti: true, idempotencyKey: "putus-rc06",
  })) === "sudah", "putusan kedua ditolak (RC-07)");
  await ajukanPencairan({ orderId: "RC06", rekening: "REK-UJI", idempotencyKey: "payout-rc06-2" });
  ok(ringkasanDanaJastip("RC06")!.totalDicairkan === 120_000, "payout tepat sekali Rp120.000 (AC-18)");

  // Admin tidak boleh memutus pesanan miliknya sendiri (AC-17).
  resetSandboxJastip();
  await lunasiPokok("ADM", 70_000);
  await bukaSengketa({ orderId: "ADM", idempotencyKey: "sengketa-adm", fotoBukti: true });
  let adminDilarang = false;
  try {
    await putusSengketa({ orderId: "ADM", adminId: "jastiper-uji", putusan: "sah", pihakBersalah: "pemesan-uji", alasan: "x", fotoBukti: true, idempotencyKey: "putus-adm" });
  } catch (e) {
    adminDilarang = (e as Error).message === ERR.ADMIN_TERLIBAT;
  }
  ok(adminDilarang, "Jastiper tidak bisa memutus sengketanya sendiri");

  // RC-08 — refund vs payout bersamaan.
  resetSandboxJastip();
  await lunasiPokok("RC08", 60_000);
  await mulaiPembelian({ orderId: "RC08", idempotencyKey: "membeli-rc08" });
  await tandaiMenungguSerahTerima({ orderId: "RC08", idempotencyKey: "serah-rc08" });
  await selesaikanSerahTerima({ orderId: "RC08", idempotencyKey: "selesai-rc08", konfirmasiPemesan: true, konfirmasiJastiper: true });
  await Promise.allSettled([
    tandaiStokHabisAtauRefund({ orderId: "RC08", alasan: "batal", idempotencyKey: "refund-rc08" }),
    ajukanPencairan({ orderId: "RC08", rekening: "REK-UJI", idempotencyKey: "payout-rc08" }),
  ]);
  const r8 = ringkasanDanaJastip("RC08")!;
  ok(r8.selisih === 0, "RC-08: ledger konsisten (selisih nol)");
  ok(!(r8.payoutStatus === "ditahan" && r8.totalDicairkan > 0), "RC-08: tidak ada pencairan saat dana ditahan");

  //AC-05 — tidak ada ketergantungan pada Saldo/Dompet/prisma.
  const src = readFileSync("lib/domain/jastiper-pembayaran.ts", "utf8").replace(/\/\/.*$/gm, "");
  ok(!/\bprisma\b/.test(src), "domain Jastip tidak mengimpor prisma");
  ok(!/from\s+["']@\/lib\/domain\/(pundi|belanja|bayar-langsung)/.test(src), "tidak mengimpor modul Saldo/Belanja");
  ok(!/\bbalance\b|\bwallet\b|\btopup\b/i.test(src), "tidak ada identifier balance/wallet/topup");
  ok(PENANDA_SANDBOX === "SANDBOX/BUTUH VALIDASI", "semua angka sandbox bertanda BUTUH VALIDASI");
  ok(cekTagihanSandbox("tidak-ada") === null, "tagihan asing tidak ditemukan");
}
