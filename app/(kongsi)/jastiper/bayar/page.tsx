import { JastiperBayarForm } from "./JastiperBayarForm";
import { PENANDA_SANDBOX, sandboxJastipAktif } from "@/lib/payment/jastiper-sandbox";

export const metadata = { title: "Bayar Dana Jastip" };

export default function BayarJastipHalaman() {
  const aktif = sandboxJastipAktif();
  return (
    <main className="mx-auto max-w-[720px] px-4 py-8">
      <div className="rounded-[8px] border-2 border-kongsi-ink bg-kongsi-beeswax px-5 py-3 text-[13px] font-semibold shadow-hard-sm">
        Tagihan dihitung server dari pesanan. Pembayaran nyata belum dibuka (gate G5) —
        di mode uji dipakai driver DOKU tiruan, tanpa uang nyata.
      </div>
      <h1 className="mt-6 font-[family-name:var(--ff-fraunces)] text-[28px] font-black text-kongsi-indigo">
        Bayar Dana Jastip
      </h1>
      <p className="mt-2 text-[13px] text-kongsi-ink-soft">
        Dana rupiah per pesanan, ditahan terpisah dan dicatat di ledger Dana Jastip. Wajib masuk
        sebagai pemesan pesanan tersebut.
      </p>

      {!aktif && (
        <p className="mt-4 rounded-[6px] border-2 border-kongsi-bad bg-kongsi-parchment p-4 text-[13px]">
          Gate produksi belum dibuka — pembayaran sandbox tidak tersedia di lingkungan ini.
        </p>
      )}
      {aktif && (
        <div className="mt-6 rounded-[8px] border-2 border-kongsi-ink bg-kongsi-parchment p-5 shadow-hard">
          <JastiperBayarForm />
        </div>
      )}

      <p className="mt-6 text-[11px] text-kongsi-ink-soft">
        Semua angka biaya/provider: {PENANDA_SANDBOX} — menunggu keputusan Tara.
      </p>
    </main>
  );
}
