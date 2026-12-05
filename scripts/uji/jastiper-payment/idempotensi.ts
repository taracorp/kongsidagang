// Uji idempotensi webhook sandbox Jastiper:
//   npx tsx --conditions=react-server scripts/uji/jastiper-payment/idempotensi.ts
import { ujiIdempotensi, jumlahGagal } from "./uji";

async function main() {
  await ujiIdempotensi();
  if (jumlahGagal()) {
    console.error(`${jumlahGagal()} gagal`);
    process.exit(1);
  }
}
main().catch((e: Error) => {
  console.error(e);
  process.exit(1);
});
