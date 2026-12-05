// Menjalankan seluruh uji pembayaran sandbox Jastiper:
//   npx tsx --conditions=react-server scripts/uji/jastiper-payment/semua.ts
import { ujiDobelKlik, ujiIdempotensi, ujiRace, jumlahGagal } from "./uji";

async function main() {
  await ujiIdempotensi();
  await ujiDobelKlik();
  await ujiRace();
  if (jumlahGagal()) {
    console.error(`${jumlahGagal()} gagal`);
    process.exit(1);
  }
  console.log("\nSemua uji pembayaran sandbox Jastiper lolos.");
}
main().catch((e: Error) => {
  console.error(e);
  process.exit(1);
});
