import Link from "next/link";
import { notFound } from "next/navigation";
import { PENANDA_SANDBOX, TOKEN_WEBHOOK_UJI, cekTagihanSandbox, sandboxJastipAktif } from "@/lib/payment/jastiper-sandbox";
import { TombolUjiBayar } from "./TombolUjiBayar";

export const dynamic = "force-dynamic";
export const metadata = { title: "Halaman bayar uji — Dana Jastip" };

export default async function HalamanBayarUji({ searchParams }: { searchParams: Promise<{ invoice?: string }> }) {
  const { invoice } = await searchParams;
  const aktif = sandboxJastipAktif();
  // Halaman bayar tiruan tidak boleh ada pada layanan produksi sama sekali.
  if (!aktif) notFound();
  const t = invoice ? cekTagihanSandbox(invoice) : null;

  return (
    <main className="mx-auto max-w-[640px] px-4 py-8">
      <p className="text-[12px] font-semibold text-kongsi-bad">HALAMAN BAYAR TIRUAN — {PENANDA_SANDBOX}</p>
      <h1 className="mt-3 font-[family-name:var(--ff-fraunces)] text-[26px] font-black text-kongsi-indigo">
        Konfirmasi Dana Jastip
      </h1>

      {!aktif ? (
        <p className="mt-5 rounded-[6px] border-2 border-kongsi-bad bg-kongsi-parchment p-4 text-[13px]">
          Gate produksi belum dibuka.
        </p>
      ) : !t ? (
        <p className="mt-5 rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 text-[13px]">
          Tagihan uji tidak ditemukan. <Link className="underline" href="/jastiper/bayar">Buat tagihan baru</Link>.
        </p>
      ) : (
        <div className="mt-5 rounded-[8px] border-2 border-kongsi-ink bg-kongsi-parchment p-5 shadow-hard">
          <p className="text-[13px]">Tagihan: <span className="font-mono">{t.invoice}</span></p>
          <p className="mt-1 text-[13px]">Jenis: {t.jenis === "pokok" ? "Dana Jastip pokok" : "Pembayaran tambahan"}</p>
          <p className="mt-2 text-[18px] font-black">Rp {t.amount.toLocaleString("id-ID")}</p>
          <p className="mt-2 text-[12px] text-kongsi-ink-soft">Status saat ini: {t.status}</p>
          <TombolUjiBayar invoice={t.invoice} token={TOKEN_WEBHOOK_UJI} amount={t.amount} />
          <Link className="mt-5 inline-block text-[12px] underline" href={`/api/jastiper/payment/status?invoice=${encodeURIComponent(t.invoice)}`}>
            Lihat status &amp; ledger (JSON)
          </Link>
        </div>
      )}
    </main>
  );
}
