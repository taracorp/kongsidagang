import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { putusModerasiJastipAction, rekonsiliasiIntentJastipAction, setujuiProfilJastiper } from "@/app/actions/jastiper";
import { antreanAdminJastip } from "@/lib/queries-jastiper";
import { getStaffSession, isAdminUp } from "@/lib/roles";

export const dynamic = "force-dynamic";

async function setujuiCalon(profileId: string) {
  "use server";
  const hasil = await setujuiProfilJastiper(profileId);
  if (hasil.error) throw new Error(hasil.error);
}

async function cekInvoice(intentId: string) {
  "use server";
  const hasil = await rekonsiliasiIntentJastipAction(intentId);
  if (hasil.error) throw new Error(hasil.error);
}

async function moderasi(form: FormData) {
  "use server";
  const hasil = await putusModerasiJastipAction(form);
  if (hasil.error) throw new Error(hasil.error);
}

export default async function AdminJastiperPage() {
  const { role } = await getStaffSession();
  if (!isAdminUp(role)) redirect("/admin");
  const data = await antreanAdminJastip();

  return (
    <div className="max-w-[760px] space-y-4">
      <div>
        <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Calon Jastiper</h2>
        <p className="mt-1 text-[13px] text-kongsi-ink-soft">
          Setujui profil calon agar dapat membuka Open Jastip. Persetujuan hanya mengubah status calon menjadi aktif.
        </p>
      </div>

      {data.calon_jastiper.length === 0 ? (
        <p className="rounded-[5px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-[13px] font-bold">
          Tidak ada calon Jastiper yang menunggu.
        </p>
      ) : (
        <div className="space-y-3">
          {data.calon_jastiper.map((profil) => (
            <div key={profil.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[5px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard-sm">
              <div>
                <div className="text-[13px] font-bold">Profil {profil.id}</div>
                <div className="mt-1 break-all text-[11px] text-kongsi-ink-soft">Akun: {profil.user_id}</div>
              </div>
              <form action={setujuiCalon.bind(null, profil.id)}>
                <button
                  type="submit"
                  className="rounded-[3px] border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-2 text-[13px] font-bold text-kongsi-parchment shadow-hard-sm"
                >
                  Setujui Jastiper
                </button>
              </form>
            </div>
          ))}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Permintaan pengembalian dana</h2>
        <p className="text-[13px] text-kongsi-ink-soft">Dana masih ditahan. Cocokkan pembayaran dan jalur refund di DOKU sebelum menyatakan dana diterima pembeli.</p>
        {data.refund_menunggu.length === 0 ? <p className="rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-sm">Tidak ada permintaan yang menunggu.</p> : data.refund_menunggu.map((r) => (
          <article key={r.id} className="rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-sm shadow-hard-sm">
            <p className="font-bold">Pesanan {r.order_id}</p>
            <p>Dana ditahan: Rp {r.nominal_dana.toLocaleString("id-ID")}</p>
            <p>Alasan: {r.alasan}</p>
            <p className="text-xs text-kongsi-ink-soft">Diajukan {new Date(r.created_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>
            <Link href={`/jastiper/${r.order_id}`} className="mt-2 inline-block font-bold text-kongsi-grenadine underline">Lihat pesanan</Link>
          </article>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Invoice DOKU perlu rekonsiliasi</h2>
        <p className="text-[13px] text-kongsi-ink-soft">Respons Checkout hilang. Cek status invoice asli di DOKU sebelum membuka pembayaran ulang.</p>
        {data.intent_tertahan.length === 0 ? <p className="rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-sm">Tidak ada invoice tertahan.</p> : data.intent_tertahan.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-sm shadow-hard-sm">
            <div><strong>{i.invoice}</strong><p>Tagihan Rp {i.bruto.toLocaleString("id-ID")}</p><p className="text-xs text-kongsi-ink-soft">Dibuat {new Date(i.created_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p></div>
            <form action={cekInvoice.bind(null, i.id)}><button type="submit" className="rounded border-2 border-kongsi-ink bg-kongsi-beeswax px-4 py-2 font-bold">Cek status DOKU</button></form>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Listing menunggu tinjauan</h2>
        <p className="text-[13px] text-kongsi-ink-soft">Periksa foto, kategori, aturan barang, lokasi, dan tenggat. Alasan keputusan wajib dicatat.</p>
        {data.listing_moderasi.length === 0 ? <p className="rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-sm">Tidak ada listing yang menunggu.</p> : data.listing_moderasi.map((o) => (
          <article key={o.id} className="space-y-2 rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-sm shadow-hard-sm">
            {o.foto_url.startsWith("/uploads/jastiper/penawaran/") && <Image src={o.foto_url} alt={`Foto ${o.judul}`} width={480} height={240} unoptimized className="aspect-[2/1] w-full rounded object-cover" />}
            <h3 className="font-fraunces text-lg font-black text-kongsi-indigo">{o.judul}</h3>
            <p>{o.jenis === "request_jastip" ? "Minta Titip" : "Open Jastip"} · {o.kategori || "Tanpa kategori"} · {o.lokasi || "Lokasi tidak diisi"}</p>
            <p>{o.deskripsi || "Tanpa keterangan"}</p>
            <p className="font-bold">Rp {o.total.toLocaleString("id-ID")} · kuota {o.kuota}</p>
            <p className="text-xs text-kongsi-ink-soft">Batas slot {new Date(o.tenggat_slot).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB · Pembuat {o.dibuat_oleh || "tamu"}</p>
            <form action={moderasi} className="space-y-2">
              <input type="hidden" name="offer_id" value={o.id} />
              <label className="block font-bold">Alasan keputusan
                <textarea name="alasan" minLength={5} maxLength={300} required rows={2} className="mt-1 w-full rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-2" />
              </label>
              <div className="flex gap-2">
                <button type="submit" name="keputusan" value="setuju" className="rounded border-2 border-kongsi-ink bg-kongsi-sage px-3 py-2 font-bold">Setujui</button>
                <button type="submit" name="keputusan" value="tolak" className="rounded border-2 border-kongsi-ink bg-kongsi-beeswax px-3 py-2 font-bold">Tolak</button>
              </div>
            </form>
          </article>
        ))}
      </section>
    </div>
  );
}
