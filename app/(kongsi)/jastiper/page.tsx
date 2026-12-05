import Link from "next/link";
import Image from "next/image";
import { katalogOpenJastip } from "@/lib/queries-jastiper";

export const dynamic = "force-dynamic";

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

export default async function JastiperPage() {
  const daftar = await katalogOpenJastip();

  return (
    <main className="mx-auto w-full max-w-[920px] px-5 py-8">
      <header className="mb-7">
        <p className="text-xs font-bold uppercase tracking-widest text-kongsi-grenadine">Titip barang lokal dan domestik</p>
        <h1 className="mt-1 font-fraunces text-4xl font-black text-kongsi-indigo">Jastiper</h1>
        <p className="mt-2 max-w-[60ch] text-sm text-kongsi-ink-soft">
          Lihat penawaran tanpa masuk. Akun baru diperlukan saat mengambil slot dan membayar.
        </p>
        <p className="mt-4 rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-3 text-xs font-semibold text-kongsi-ink-soft">
          Checkpoint publik: Jastiper sudah dapat dijelajahi, tetapi pembayaran Dana Jastip
          belum dibuka. Tidak ada transaksi uang nyata di halaman ini.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/jastiper/buka" className="rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-3 text-sm font-bold text-kongsi-parchment shadow-hard">Buka Jastip</Link>
          <Link href="/jastiper/minta" className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-2 px-4 py-3 text-sm font-bold text-kongsi-ink shadow-hard">Minta Titip</Link>
          <Link href="/jastiper/permintaan" className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-2 px-4 py-3 text-sm font-bold text-kongsi-ink shadow-hard">Lihat permintaan</Link>
          <Link href="/jastiper/daftar" className="rounded border-2 border-kongsi-ink bg-kongsi-beeswax px-4 py-3 text-sm font-bold text-kongsi-ink shadow-hard">Jadi Jastiper</Link>
        </div>
      </header>

      <h2 className="mb-4 font-fraunces text-xl font-black text-kongsi-indigo">Penawaran tersedia</h2>
      {daftar.length === 0 ? (
        <p className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-5 text-sm text-kongsi-ink-soft">
          Belum ada penawaran Jastip yang tersedia. Coba lagi nanti atau buat permintaan titip.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {daftar.map((p) => (
            <Link key={p.id} href={`/jastiper/${p.id}`} className="rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
              {p.foto_url.startsWith("/uploads/jastiper/penawaran/") && <Image src={p.foto_url} alt={`Foto ${p.judul}`} width={480} height={320} unoptimized className="mb-3 aspect-[3/2] w-full rounded object-cover" />}
              <p className="text-xs font-bold uppercase text-kongsi-grenadine">{p.kategori || "Open Jastip"}</p>
              <h3 className="mt-1 font-fraunces text-xl font-black text-kongsi-indigo">{p.judul}</h3>
              <p className="mt-2 text-sm text-kongsi-ink-soft">{p.lokasi || "Lokasi akan diinformasikan mitra"}</p>
              <p className="mt-3 font-fraunces text-lg font-black text-kongsi-ink">{rupiah(p.total)}</p>
              <p className="mt-1 text-xs text-kongsi-ink-soft">Sisa {p.sisa_kuota} dari {p.kuota} slot · tutup {new Date(p.tenggat_slot).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
