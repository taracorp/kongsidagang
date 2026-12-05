import { chromium } from "playwright";

const base = process.env.JASTIPER_UI_URL ?? "http://localhost:3020";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

try {
  await page.goto(`${base}/jastiper`, { waitUntil: "networkidle" });
  const tautan = page.getByRole("link", { name: "Daftar sebagai Jastiper" });
  await tautan.waitFor({ state: "visible" });
  await tautan.click();
  await page.waitForURL("**/jastiper/daftar");
  await page.getByRole("heading", { name: "Daftar sebagai Jastiper" }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Daftar sebagai Jastiper" }).waitFor({ state: "visible" });
  console.log("PASS MR-12: jalur pendaftaran Jastiper tersedia dari katalog");
} finally {
  await browser.close();
}
