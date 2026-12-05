"use client";

import Link from "next/link";
import { FormPenawaran } from "@/components/jastiper/FormPenawaran";

export default function MintaTitipPage() {
  return (
    <main className="mx-auto w-full max-w-[520px] px-5 py-8">
      <header className="mb-6">
        <Link href="/jastiper" className="text-[12px] font-bold text-kongsi-grenadine-dark underline">
          ← Kembali ke Jastiper
        </Link>
        <h1 className="mt-3 font-fraunces text-[30px] font-black leading-tight text-kongsi-indigo">
          Minta Titip
        </h1>
        <p className="mt-1 text-[13px] leading-snug text-kongsi-ink-soft">
          Isi permintaan dan estimasi biayamu. Draft bisa disimpan tanpa akun; satu penawaran sederhana akan dikirim Jastiper.
        </p>
      </header>

      <FormPenawaran jalur="minta" />
    </main>
  );
}
