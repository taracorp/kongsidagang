"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

function sisaWaktu(iso: string, now: number): string {
  const diff = new Date(iso).getTime() - now;
  if (!Number.isFinite(diff) || diff <= 0) return "Tenggat lewat";
  const menit = Math.floor(diff / 60000);
  const hari = Math.floor(menit / 1440);
  const jam = Math.floor((menit % 1440) / 60);
  const sisaMenit = menit % 60;
  if (hari > 0) return `${hari} hari ${jam} jam lagi`;
  if (jam > 0) return `${jam} jam ${sisaMenit} menit lagi`;
  return `${sisaMenit} menit lagi`;
}

/** Kuota + tenggat wajib tampil di tiap penawaran (PRD §4.4). */
export function KuotaTenggat({
  kuota,
  terisi,
  tenggat,
  label = "Tutup slot",
}: {
  kuota: number;
  terisi: number;
  tenggat: string;
  label?: string;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const teks = sisaWaktu(tenggat, now);
  const tersisa = Math.max(0, kuota - terisi);
  const persen = kuota > 0 ? Math.min(100, Math.round((terisi / kuota) * 100)) : 0;
  const habis = tersisa === 0;

  return (
    <div className="rounded-[4px] border-[1.5px] border-kongsi-ink bg-kongsi-parchment px-3 py-[9px]">
      <div className="mb-[7px] flex items-baseline justify-between gap-2 text-[12px] font-bold">
        <span className={cn(habis && "text-kongsi-bad")}>
          Kuota {tersisa} dari {kuota} tersisa
        </span>
        <span className="text-right text-kongsi-ink-soft">{label}: {teks}</span>
      </div>
      <div
        className="h-[7px] w-full overflow-hidden rounded-full border border-kongsi-ink bg-kongsi-parchment-3"
        role="progressbar"
        aria-valuenow={terisi}
        aria-valuemin={0}
        aria-valuemax={kuota}
        aria-label="Kuota terisi"
      >
        <div
          className={cn("h-full", habis ? "bg-kongsi-bad" : "bg-kongsi-grenadine")}
          style={{ width: `${persen}%` }}
        />
      </div>
    </div>
  );
}
