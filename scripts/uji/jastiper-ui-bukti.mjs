// Uji browser + HTTP untuk Bukti Beli privat (MR-16).
// Membuktikan: UI mengirim BERKAS (bukan metadata), tidak ada URL /uploads publik di halaman,
// /uploads/privat/* TIDAK bisa diakses publik, route bukti menolak tamu (401), dan route publik
// lain tetap berfungsi (kontrol positif).
//
//   JASTIPER_UI_URL=http://localhost:3020 node scripts/uji/jastiper-ui-bukti.mjs
//
// Wajib memakai host "localhost": Next 16 memblokir dev resource untuk origin 127.0.0.1 sehingga
// hidrasi client tidak jalan dan tombol tidak bisa diklik.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";

const base = process.env.JASTIPER_UI_URL ?? "http://localhost:3020";
const akar = process.cwd();
const dirBocor = path.join(akar, ".uploads", "privat", "jastip", "uji-bocor");
const berkasBocor = path.join(dirBocor, "bocor.jpg");
const berkasPublik = path.join(akar, ".uploads", "barter", "22372bb6-2937-4700-b5fa-f28be585dd84", "1791261767261-bed99d34.png");

const foto = await sharp({ create: { width: 80, height: 60, channels: 3, background: "#2e86c1" } })
  .jpeg()
  .withExif({ IFD0: { Make: "UjiCam", Model: "GPSX" }, GPS: { GPSLatitude: "1/1 2/1 3/1", GPSLatitudeRef: "S" } })
  .toBuffer();

let gagal = 0;
const ok = (c, m) => { console.log(c ? "✓" : "✗", m); if (!c) gagal++; };

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(30000);
const galatKonsol = [];
page.on("pageerror", (e) => galatKonsol.push(e.message));

try {
  // Berkas "bocor" di folder privat untuk menguji route publik.
  await mkdir(dirBocor, { recursive: true });
  await writeFile(berkasBocor, foto);

  // 1) Route publik WAJIB menolak folder privat, termasuk pemisah terselubung %2F.
  const rPrivat = await fetch(`${base}/uploads/privat/jastip/uji-bocor/bocor.jpg`);
  ok(rPrivat.status === 404, `/uploads/privat/... ditolak (status ${rPrivat.status})`);
  const rEncoded = await fetch(`${base}/uploads/privat%2Fjastip%2Fuji-bocor%2Fbocor.jpg`);
  ok(rEncoded.status === 404, `/uploads/privat%2F... (pemisah terselubung) ditolak (status ${rEncoded.status})`);
  const rEncodedHuruf = await fetch(`${base}/uploads/%70rivat/jastip/uji-bocor/bocor.jpg`);
  ok(rEncodedHuruf.status === 404, `/uploads/%70rivat/... ditolak (status ${rEncodedHuruf.status})`);
  const rPublik = await fetch(`${base}/uploads/barter/22372bb6-2937-4700-b5fa-f28be585dd84/1791261767261-bed99d34.png`);
  ok(rPublik.status === 200, `kontrol positif: berkas publik biasa tetap 200 (status ${rPublik.status})`);

  // 2) Route bukti terotorisasi menolak tamu.
  const rBukti = await fetch(`${base}/api/jastiper/bukti/uji-tidak-ada`);
  ok(rBukti.status === 401, `/api/jastiper/bukti/... tanpa sesi = 401 (status ${rBukti.status})`);

  // 3) UI Bukti Beli
  console.log("… buka halaman bukti");
  await page.goto(`${base}/jastiper/JT-1042/bukti`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Bukti Beli", exact: true }).waitFor({ state: "visible" });
  ok(true, "halaman Bukti Beli tampil");

  const input = page.locator('input[type="file"][name="foto"]');
  ok(await input.count() === 1, "ada input berkas foto (dikirim sebagai File)");
  ok((await input.getAttribute("accept"))?.includes("image/jpeg"), "input membatasi tipe gambar");
  ok((await input.getAttribute("capture")) === "environment", "input meminta kamera belakang");

  const teks = await page.locator("body").innerText();
  ok(/diproses di server/i.test(teks) && /storage privat/i.test(teks), "UI menjelaskan pemrosesan server + storage privat");
  ok(/Bukti privat — belum dipublikasikan/.test(teks), "label bukti privat tampil");
  ok(!/\/uploads\//.test(teks), "tidak ada URL /uploads di teks halaman");

  const html = await page.content();
  ok(!/["']\/uploads\//.test(html), "tidak ada src/href /uploads di HTML");

  console.log("… kirim tanpa sesi");
  // 4) Kirim tanpa sesi → server menolak (membuktikan aksi benar-benar terhubung ke server).
  await input.setInputFiles({ name: "bukti.jpg", mimeType: "image/jpeg", buffer: foto });
  const tombol = page.getByRole("button", { name: "Simpan Bukti" });
  await tombol.waitFor({ state: "visible" });
  ok(await tombol.isEnabled(), "tombol Simpan Bukti aktif setelah foto dipilih");
  await tombol.click();
  const alert = page.locator('div[role="alert"]').filter({ hasText: /Silakan masuk dulu/i });
  await alert.waitFor({ state: "visible", timeout: 30000 });
  const pesan = (await alert.innerText()).trim();
  ok(/Silakan masuk dulu/i.test(pesan), `tamu ditolak server: "${pesan}"`);

  console.log("… screenshot");
  await page.screenshot({ path: "/tmp/opencode/kd-bukti-privat-mobile.png", fullPage: true });
  ok(galatKonsol.length === 0, `tidak ada error hidrasi/konsol (${galatKonsol.length})`);
} finally {
  await browser.close();
  await rm(dirBocor, { recursive: true, force: true });
}

console.log(gagal ? `\n${gagal} uji gagal.` : "\nSemua uji browser Bukti privat lulus.");
if (gagal) process.exit(1);
