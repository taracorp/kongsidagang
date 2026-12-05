// Uji dobel klik sandbox Jastiper:
//   npx tsx --conditions=react-server scripts/uji/jastiper-payment/dobel-klik.ts
import { ujiDobelKlik, jumlahGagal } from "./uji";

async function main() {
  await ujiDobelKlik();
  if (jumlahGagal()) {
    console.error(`${jumlahGagal()} gagal`);
    process.exit(1);
  }
}
main().catch((e: Error) => {
  console.error(e);
  process.exit(1);
});
