import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.JASTIPER_UI_URL ?? "http://localhost:3020";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

try {
  await page.goto(`${base}/jastiper/JT-1042`, { waitUntil: "networkidle" });
  await page.getByLabel("Pratinjau status").selectOption("menunggu_persetujuan_harga");

  const lanjut = page.getByRole("button", { name: /Mulai beli|Lanjut ke Siap dibeli/ });
  assert.equal(await lanjut.isDisabled(), true, "tombol lanjut harus terkunci sebelum persetujuan");

  await page.getByLabel("Saya setuju dengan harga versi baru").check();
  await page.getByRole("button", { name: "Setuju & bayar tambahan" }).click();

  assert.equal(await lanjut.isDisabled(), false, "tombol lanjut harus aktif setelah setuju dan tambahan lunas");
  await lanjut.click();
  await page.getByRole("button", { name: /Jastiper: mulai beli/ }).waitFor({ state: "visible" });

  console.log("PASS MR-14: lanjut kembali ke Siap dibeli, lalu Jastiper dapat mulai beli");
} finally {
  await browser.close();
}
