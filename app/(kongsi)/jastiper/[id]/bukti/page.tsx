import Link from "next/link";
import { notFound } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { detailPesanan } from "@/lib/queries-jastiper";
import { UnggahBukti } from "@/components/jastiper/UnggahBukti";

export const dynamic = "force-dynamic";

export default async function BuktiJastipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) notFound();
  const pesanan = await detailPesanan(id, user.id);
  if (!pesanan) notFound();

  return (
    <main className="mx-auto w-full max-w-[520px] px-5 py-8">
      <Link href={`/jastiper/${id}`} className="text-xs font-bold text-kongsi-grenadine underline">← Kembali ke pesanan</Link>
      <h1 className="mt-4 font-fraunces text-3xl font-black text-kongsi-indigo">Bukti Beli</h1>
      <p className="mt-1 text-sm text-kongsi-ink-soft">Pesanan {pesanan.invoice} · versi penawaran {pesanan.offer_version}</p>
      <div className="mt-5"><UnggahBukti orderId={id} versi={pesanan.offer_version} /></div>
    </main>
  );
}
