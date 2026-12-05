"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * "Masuk gedung tua tanpa diminta identitas" (PRD §1.2):
 * daftar hanya diminta saat mau berkomitmen & membayar. Sandbox — tidak ada auth nyata di sini.
 */
export function GerbangMasuk({
  label = "Kirim & bayar Dana Jastip",
  onSelesai,
}: {
  label?: string;
  onSelesai?: () => void;
}) {
  const [tampil, setTampil] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setTampil(true)}
        className="rounded-[3px] border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-3 text-[13px] font-bold text-kongsi-parchment shadow-hard transition-transform hover:translate-x-[2px] hover:translate-y-[2px]"
      >
        {label}
      </button>

      {tampil ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-kongsi-ink/60 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Masuk atau daftar">
          <div className={cn("w-full max-w-[420px] rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-5 shadow-hard-lg")}>
            <div className="mb-2 text-[26px]" aria-hidden="true">🚪</div>
            <h3 className="mb-1 font-fraunces text-xl font-black text-kongsi-indigo">
              Hanya ini yang perlu identitas
            </h3>
            <p className="mb-4 text-[13px] leading-snug text-kongsi-ink-soft">
              Kamu sudah bebas melihat penawaran dan menyusun draft. Masuk atau daftar hanya saat mau berkomitmen dan membayar Dana Jastip.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Link href="/masuk" className="rounded-[3px] border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-3 text-center text-[13px] font-bold text-kongsi-parchment no-underline shadow-hard-sm">
                Masuk
              </Link>
              <Link href="/masuk" className="rounded-[3px] border-2 border-kongsi-ink bg-kongsi-beeswax px-4 py-3 text-center text-[13px] font-bold text-kongsi-ink no-underline shadow-hard-sm">
                Daftar
              </Link>
            </div>
            <button
              type="button"
              onClick={() => {
                setTampil(false);
                onSelesai?.();
              }}
              className="mt-3 w-full rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment px-4 py-2 text-[12px] font-bold"
            >
              Simulasikan sudah masuk (sandbox)
            </button>
            <button
              type="button"
              onClick={() => setTampil(false)}
              className="mt-2 w-full text-[12px] font-bold text-kongsi-ink-soft underline"
            >
              Kembali lihat-lihat dulu
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
