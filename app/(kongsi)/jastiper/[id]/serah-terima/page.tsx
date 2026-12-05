import Link from "next/link";
import { notFound } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { detailPesanan } from "@/lib/queries-jastiper";
import { SerahTerimaNyata } from "@/components/jastiper/SerahTerimaNyata";

export const dynamic = "force-dynamic";

export default async function SerahTerimaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) notFound();
  const pesanan = await detailPesanan(id, user.id);
  if (!pesanan) notFound();

  return (
    <main className="mx-auto w-full max-w-[560px] px-5 py-8">
      <Link href={`/jastiper/${id}`} className="text-xs font-bold text-kongsi-grenadine underline">← Kembali ke pesanan</Link>
      <h1 className="mt-4 font-fraunces text-3xl font-black text-kongsi-indigo">Serah terima</h1>
      <p className="mb-5 mt-1 text-sm text-kongsi-ink-soft">Pesanan {pesanan.invoice} · status {pesanan.status.replaceAll("_", " ")}</p>
      {pesanan.sengketa && <p className="mb-4 rounded border-2 border-kongsi-ink bg-kongsi-beeswax p-3 text-sm">Ada sengketa terbuka. Pencairan dibekukan.</p>}
      <SerahTerimaNyata orderId={id} peran={pesanan.peran_user} mode={pesanan.serah_terima?.mode ?? null} status={pesanan.status} />
    </main>
  );
}
