// Uji murni JastipPaymentIntent TANPA database — dijalankan:
//   npx tsx scripts/uji/jastiper/intent-murni.ts
// Fokus: invoice beku per (pesanan, tahap, versi penawaran) dan bruto = neto + biaya DOKU.
// Tidak membaca .env, tidak menyentuh DB, tidak memanggil DOKU.

import assert from "node:assert/strict";

// Kunci daftar metode agar uji tidak bergantung isi env mesin penguji.
process.env.NEXT_PUBLIC_DOKU_METODE = "QRIS,VIRTUAL_ACCOUNT_BCA,EMONEY_DANA";

async function main() {
  const I = await import("@/lib/domain/jastiper/payment-intent");

  let lolos = 0;
  const ok = (c: boolean, m: string) => { assert.ok(c, m); lolos++; console.log("✓", m); };
  const galat = (f: () => unknown) => { try { f(); return ""; } catch (e) { return (e as Error).message; } };

  // ---------- Invoice: pokok tetap, tambahan berulang tidak bentrok ----------
  ok(I.invoiceIntent("JT-ABC123", "pokok", 1) === "JT-ABC123",
    "invoice pokok memakai invoice pesanan apa adanya");
  ok(I.invoiceIntent("JT-ABC123", "tambahan", 2) === "JT-ABC123-T2",
    "invoice tambahan versi 2 = <invoice>-T2");
  ok(I.invoiceIntent("JT-ABC123", "tambahan", 3) === "JT-ABC123-T3",
    "invoice tambahan versi 3 = <invoice>-T3 (tidak bentrok dengan versi 2)");
  ok(I.invoiceIntent("JT-ABC123", "tambahan", 2) !== I.invoiceIntent("JT-ABC123", "tambahan", 3),
    "dua versi tambahan menghasilkan invoice berbeda");
  ok(I.invoiceIntent("JT-ABC123", "pokok", 1, 2) === "JT-ABC123-A2",
    "retry pokok mendapat invoice A2");
  ok(I.invoiceIntent("JT-ABC123", "tambahan", 2, 2) === "JT-ABC123-T2-A2",
    "retry tambahan mendapat invoice T2-A2");
  ok(galat(() => I.invoiceIntent("JT-ABC123", "pokok", 1, 0)).includes("percobaan"),
    "nomor percobaan 0 ditolak");
  ok(galat(() => I.invoiceIntent("JT-ABC123", "tambahan", 0)).includes("Versi"),
    "versi penawaran <= 0 ditolak");
  ok(galat(() => I.invoiceIntent("JT-ABC123", "tambahan", 2.5)).includes("Versi"),
    "versi penawaran pecahan ditolak");
  ok(galat(() => I.invoiceIntent("JT-ABC123-T2", "tambahan", 3)).includes("tambahan"),
    "invoice tambahan tidak boleh ditumpuk lagi");
  ok(galat(() => I.invoiceIntent("  ", "pokok", 1)).includes("Invoice"),
    "invoice kosong ditolak");

  // ---------- Rincian: neto dana Jastip + biaya DOKU = bruto tagihan ----------
  const qris = I.rincianIntent({ neto: 100_000, metode: "QRIS" });
  ok(qris.neto_dana === 100_000, "neto dana Jastip disimpan utuh");
  ok(Number.isInteger(qris.biaya_doku) && qris.biaya_doku > 0, "biaya DOKU bilangan bulat rupiah > 0");
  ok(qris.bruto === qris.neto_dana + qris.biaya_doku, "bruto = neto + biaya DOKU (QRIS)");
  ok(qris.bruto > qris.neto_dana, "pembeli menanggung biaya DOKU, bukan dipotong dari dana Jastip");

  const va = I.rincianIntent({ neto: 100_000, metode: "VIRTUAL_ACCOUNT_BCA" });
  ok(va.bruto === va.neto_dana + va.biaya_doku && va.biaya_doku > 0,
    "bruto = neto + biaya DOKU (VA)");
  ok(va.bruto !== qris.bruto, "metode berbeda menghasilkan bruto berbeda");

  ok(I.rincianIntent({ neto: 100_000, metode: "QRIS" }).bruto === qris.bruto,
    "rincian deterministik untuk input yang sama");
  ok(galat(() => I.rincianIntent({ neto: 0, metode: "QRIS" })).includes("Neto"),
    "neto 0 ditolak");
  ok(galat(() => I.rincianIntent({ neto: -1, metode: "QRIS" })).includes("Neto"),
    "neto negatif ditolak");
  ok(galat(() => I.rincianIntent({ neto: 10.5, metode: "QRIS" })).includes("Neto"),
    "neto pecahan ditolak");
  ok(galat(() => I.rincianIntent({ neto: 100_000, metode: "EMONEY_DANA" })).includes("QRIS/VA"),
    "metode selain QRIS/VA ditolak");
  ok(galat(() => I.rincianIntent({ neto: 100_000, metode: "TIDAK_ADA" })).includes("Metode"),
    "metode tak dikenal ditolak");

  console.log(`\n${lolos} uji intent murni lolos.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
