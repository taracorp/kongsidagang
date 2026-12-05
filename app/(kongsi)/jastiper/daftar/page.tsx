import Link from "next/link";
import { DaftarJastiperForm } from "@/components/jastiper/DaftarJastiperForm";

export default function DaftarJastiperPage() {
  return (
    <main className="mx-auto w-full max-w-[520px] px-5 py-8">
      <Link href="/jastiper" className="text-[12px] font-bold text-kongsi-grenadine-dark underline">
        ← Kembali ke Jastiper
      </Link>
      <header className="mb-6">
        <h1 className="font-fraunces text-[30px] font-black leading-tight text-kongsi-indigo">
          Daftar sebagai Jastiper
        </h1>
        <p className="mt-2 text-[13px] leading-snug text-kongsi-ink-soft">
          Ajukan profil Jastiper. Pengurus meninjau profil sebelum Anda dapat membuka penawaran.
        </p>
      </header>
      <DaftarJastiperForm />
    </main>
  );
}
