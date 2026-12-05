"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { daftarJastiper } from "@/app/actions/jastiper";
import { KongsiButton } from "@/components/kongsi/KongsiButton";

type HasilDaftar = Awaited<ReturnType<typeof daftarJastiper>>;

const statusTeks: Record<string, string> = {
  calon: "Pendaftaran diterima. Profil menunggu persetujuan pengurus.",
  aktif: "Profil Jastiper sudah aktif.",
  dibekukan: "Profil Jastiper dibekukan. Hubungi Kantor Kongsi.",
  dicoret: "Profil Jastiper dicoret. Hubungi Kantor Kongsi.",
};

export function DaftarJastiperForm() {
  const [hasil, setHasil] = useState<HasilDaftar | null>(null);
  const [pending, startTransition] = useTransition();
  const status = hasil?.data?.status;

  function kirim() {
    startTransition(async () => {
      setHasil(await daftarJastiper());
    });
  }

  return (
    <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      <h2 className="font-fraunces text-lg font-black text-kongsi-indigo">Profil Jastiper</h2>
      <p className="mt-2 text-[13px] leading-snug text-kongsi-ink-soft">
        Pendaftaran membuat profil berstatus calon. Pengurus Kantor Kongsi menyetujuinya sebelum Open Jastip dapat dibuka.
      </p>

      <KongsiButton block className="mt-4" disabled={pending} onClick={kirim}>
        {pending ? "Mendaftarkan…" : "Daftar sebagai Jastiper"}
      </KongsiButton>
      <p className="mt-2 text-[11px] leading-snug text-kongsi-ink-soft">
        Klik ulang aman: satu akun hanya memiliki satu profil Jastiper.
      </p>

      {hasil?.error ? (
        <div role="alert" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[13px] font-bold text-kongsi-bad">
          {hasil.error}
          {/masuk/i.test(hasil.error) ? (
            <div className="mt-2">
              <Link href="/masuk" className="underline">Masuk atau daftar akun</Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {status ? (
        <div role="status" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-sage px-3 py-2 text-[13px] font-bold">
          {statusTeks[status] ?? `Status profil: ${status}`}
        </div>
      ) : null}

      {status === "aktif" ? (
        <Link
          href="/jastiper/buka"
          className="mt-3 block rounded-[3px] border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-3 text-center text-[13px] font-bold text-kongsi-parchment no-underline shadow-hard-sm"
        >
          Buka Open Jastip
        </Link>
      ) : null}
    </section>
  );
}
