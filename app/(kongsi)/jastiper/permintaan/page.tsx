import Link from "next/link";
import Image from "next/image";
import { permintaanTersedia } from "@/lib/queries-jastiper";

export const dynamic = "force-dynamic";

export default async function DaftarPermintaanJastip() {
  const daftar = await permintaanTersedia();
  return <main className="mx-auto w-full max-w-[720px] px-5 py-8">
    <Link href="/jastiper" className="text-sm font-bold text-kongsi-grenadine underline">← Jastiper</Link>
    <h1 className="mt-4 font-fraunces text-3xl font-black text-kongsi-indigo">Permintaan titip</h1>
    <p className="mt-2 text-sm text-kongsi-ink-soft">Jastiper aktif dapat menjawab satu permintaan dengan harga, jasa, dan jadwal yang disepakati.</p>
    <div className="mt-5 space-y-4">{daftar.length ? daftar.map((p) => <Link key={p.id} href={`/jastiper/permintaan/${p.id}`} className="block rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      {p.foto_url.startsWith("/uploads/jastiper/penawaran/") && <Image src={p.foto_url} alt={`Referensi ${p.judul}`} width={480} height={240} unoptimized className="mb-3 aspect-[2/1] w-full rounded object-cover" />}
      <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">{p.judul}</h2>
      <p className="mt-1 text-sm text-kongsi-ink-soft">{p.lokasi} · hingga {new Date(p.tenggat_slot).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>
    </Link>) : <p className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-4 text-sm">Belum ada permintaan aktif.</p>}</div>
  </main>;
}
