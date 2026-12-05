import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { detailPermintaan } from "@/lib/queries-jastiper";
import { FormPenawaran } from "@/components/jastiper/FormPenawaran";

export const dynamic = "force-dynamic";

export default async function JawabPermintaanJastip({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await detailPermintaan(id);
  if (!p) notFound();
  return <main className="mx-auto w-full max-w-[640px] space-y-5 px-5 py-8">
    <Link href="/jastiper/permintaan" className="text-sm font-bold text-kongsi-grenadine underline">← Semua permintaan</Link>
    <header><p className="text-xs font-bold uppercase text-kongsi-grenadine">Minta Titip</p><h1 className="mt-1 font-fraunces text-3xl font-black text-kongsi-indigo">{p.judul}</h1><p className="mt-2 text-sm text-kongsi-ink-soft">Lokasi: {p.lokasi} · batas jawab {new Date(p.tenggat_slot).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p></header>
    {p.foto_url.startsWith("/uploads/jastiper/penawaran/") && <Image src={p.foto_url} alt={`Referensi ${p.judul}`} width={640} height={400} unoptimized className="w-full rounded border-2 border-kongsi-ink object-cover shadow-hard" />}
    <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Kirim penawaranmu</h2>
    <FormPenawaran jalur="open" requestId={id} />
  </main>;
}
