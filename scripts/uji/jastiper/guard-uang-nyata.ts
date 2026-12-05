// Uji tanpa DB: aksi ledger manual tidak boleh mengaku memindahkan uang nyata.
import assert from "node:assert/strict";
import type { JastipDb } from "@/lib/domain/jastiper/db";

process.env.JASTIPER_GATE_DITANDATANGANI = "true";
process.env.JASTIPER_MODE_SANDBOX = "false";
process.env.DATABASE_URL = "postgresql://mock:mock@127.0.0.1:5432/mock";

async function pesanGalat(jalankan: () => Promise<unknown>) {
  try { await jalankan(); return ""; } catch (e) { return (e as Error).message; }
}

async function main() {
  assert.equal(process.env.NODE_ENV, "production", "jalankan dengan NODE_ENV=production");
  process.env.IZINKAN_MOCK = "true";
  process.env.DOKU_MOCK = "true";
  process.env.JASTIPER_MODE_SANDBOX = "true";
  const { sandboxJastipAktif, pastikanSandboxJastip } = await import("@/lib/payment/jastiper-sandbox");
  const { modeSandbox, pastikanAlurKeluarUangNyataSiap, pastikanDriverJastipNyata } = await import("@/lib/domain/jastiper/aturan");
  assert.equal(sandboxJastipAktif(), false, "sandbox Jastiper harus mati di produksi meski mock global diizinkan");
  assert.equal(modeSandbox(), false, "pembukuan sandbox Jastiper harus mati di produksi");
  assert.throws(() => pastikanSandboxJastip(), /Gate produksi/);
  assert.throws(() => pastikanDriverJastipNyata("tiruan"), /Pembayaran tiruan/);
  assert.doesNotThrow(() => pastikanDriverJastipNyata("doku"));
  process.env.JASTIPER_DOKU_HOLD_ACTIVE = "true";
  process.env.JASTIPER_DOKU_RELEASE_ACTIVE = "true";
  assert.throws(() => pastikanAlurKeluarUangNyataSiap(), /refund DOKU dan pencairan bank belum terverifikasi/);
  const { kembalikanDana } = await import("@/lib/domain/jastiper/dana");
  const { tandaiCair } = await import("@/lib/domain/jastiper/pencairan");
  const db = {} as JastipDb;

  assert.match(await pesanGalat(() => kembalikanDana(db, "order-1", 100_000, "refund-uji-1", "stok habis")), /Ledger refund uang nyata menunggu bukti penyedia/);
  assert.match(await pesanGalat(() => tandaiCair("payout-1", "admin-1", "ref-manual", "payout-uji-1")), /Pencairan bank nyata belum terverifikasi/);
  console.log("Guard uang nyata: Checkout produksi, sandbox, driver tiruan, refund, dan pencairan manual ditolak.");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
