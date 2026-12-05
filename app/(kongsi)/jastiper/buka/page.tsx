"use client";

import Link from "next/link";
import { FormPenawaran } from "@/components/jastiper/FormPenawaran";

export default function BukaJastipPage() {
  return (
    <main className="mx-auto w-full max-w-[520px] px-5 py-8">
      <header className="mb-6">
        <Link href="/jastiper" className="text-[12px] font-bold text-kongsi-grenadine-dark underline">
          ← Kembali ke Jastiper
        </Link>
        <h1 className="mt-3 font-fraunces text-[30px] font-black leading-tight text-kongsi-indigo">
          Buka Open Jastip
        </h1>
        <p className="mt-1 text-[13px] leading-snug text-kongsi-ink-soft">
          Barang spesifik, kuota, tenggat, foto, dan kalkulator biaya wajib ada sebelum penawaran masuk katalog.
        </p>
      </header>

      <FormPenawaran jalur="open" />
    </main>
  );
}
