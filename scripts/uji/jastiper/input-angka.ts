import assert from "node:assert/strict";
import { angkaFormJastip } from "@/lib/domain/jastiper/input-angka";

async function main() {
  process.env.JASTIPER_MODE_SANDBOX = "true";
  process.env.KONGSI_PKP = "false";
  process.env.NEXT_PUBLIC_DOKU_METODE = "QRIS,VIRTUAL_ACCOUNT_BCA";
  const { hitungBiaya } = await import("@/lib/domain/jastiper/biaya");
  const { rincianIntent } = await import("@/lib/domain/jastiper/payment-intent");
  assert.equal(angkaFormJastip("100000", "Harga"), 100_000);
  assert.equal(angkaFormJastip(null, "Ongkir", true), 0);
  for (const salah of ["-100", "+100", "1.000", "1.5", "1e3", " 100", "01", "2147483648", "9007199254740993"]) {
    assert.throws(() => angkaFormJastip(salah, "Harga"), /wajib|melebihi/, `Input ${salah} harus ditolak.`);
  }
  assert.throws(() => angkaFormJastip(new File(["x"], "angka.txt"), "Harga"));
  assert.throws(() => hitungBiaya({ harga_barang: 2_147_483_647, jasa_jastiper: 1 }), /Total Dana Jastip/);
  assert.throws(() => hitungBiaya({ harga_barang: 2_147_483_648 }), /batas sistem/);
  assert.throws(() => rincianIntent({ neto: 2_147_483_647, metode: "QRIS" }), /batas angka sistem/);
  console.log("Input angka Jastiper: minus, desimal, eksponen, pemisah, File, dan overflow ditolak.");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
