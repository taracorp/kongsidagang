// Uji DB development: admin tidak dapat mengaktifkan profilnya sendiri.
import { config } from "dotenv";
config({ path: ".env.local" });

const ADMIN = "uji-profil-admin";
const MITRA = "uji-profil-mitra";

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const { setujuiProfilOlehAdmin } = await import("@/lib/domain/jastiper/profil");
  async function bersih() {
    await jdb.jastiperProfile.deleteMany({ where: { user_id: { in: [ADMIN, MITRA] } } });
    await jdb.user.deleteMany({ where: { id: { in: [ADMIN, MITRA] } } });
  }
  await bersih();
  try {
    for (const id of [ADMIN, MITRA]) {
      await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
    }
    const sendiri = await jdb.jastiperProfile.create({ data: { user_id: ADMIN } });
    const calon = await jdb.jastiperProfile.create({ data: { user_id: MITRA } });
    let ditolak = false;
    try { await setujuiProfilOlehAdmin(sendiri.id, ADMIN); }
    catch (e) { ditolak = (e as Error).message.includes("miliknya sendiri"); }
    if (!ditolak || (await jdb.jastiperProfile.findUniqueOrThrow({ where: { id: sendiri.id } })).status !== "calon") {
      throw new Error("Persetujuan profil sendiri harus ditolak tanpa mutasi.");
    }
    await setujuiProfilOlehAdmin(calon.id, ADMIN);
    if ((await jdb.jastiperProfile.findUniqueOrThrow({ where: { id: calon.id } })).status !== "aktif") {
      throw new Error("Persetujuan profil mitra gagal.");
    }
    let ulangDitolak = false;
    try { await setujuiProfilOlehAdmin(calon.id, ADMIN); }
    catch (e) { ulangDitolak = (e as Error).message.includes("status calon"); }
    if (!ulangDitolak) throw new Error("Persetujuan ulang harus ditolak.");
    console.log("Profil Jastiper DB: tinjauan diri ditolak, mitra lain disetujui sekali.");
  } finally { await bersih(); }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
