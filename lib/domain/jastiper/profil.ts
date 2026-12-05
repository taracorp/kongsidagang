import "server-only";
import { jdb } from "./db";

/** Pengurus tidak dapat mengaktifkan profil Jastiper miliknya sendiri. */
export async function setujuiProfilOlehAdmin(profileId: string, adminUserId: string): Promise<void> {
  if (!adminUserId) throw new Error("Identitas pengurus tidak tersedia.");
  const profil = await jdb.jastiperProfile.findUnique({ where: { id: profileId } });
  if (!profil || profil.status !== "calon") throw new Error("Profil tidak dalam status calon.");
  if (profil.user_id === adminUserId) throw new Error("Pengurus tidak boleh menyetujui profil Jastiper miliknya sendiri.");
  const r = await jdb.jastiperProfile.updateMany({
    where: { id: profileId, status: "calon", user_id: { not: adminUserId } },
    data: { status: "aktif", disetujui_at: new Date() },
  });
  if (r.count !== 1) throw new Error("Profil berubah saat diproses; periksa kembali.");
}
