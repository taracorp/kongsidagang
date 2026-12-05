// Uji race condition sandbox Jastiper:
//   npx tsx --conditions=react-server scripts/uji/jastiper-payment/race.ts
import { ujiRace, jumlahGagal } from "./uji";

async function main() {
  await ujiRace();
  if (jumlahGagal()) {
    console.error(`${jumlahGagal()} gagal`);
    process.exit(1);
  }
}
main().catch((e: Error) => {
  console.error(e);
  process.exit(1);
});
