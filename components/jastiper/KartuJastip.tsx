import Link from "next/link";
import { cn } from "@/lib/utils";
import { formatDana, hitungEstimasi } from "./konstanta";
import type { PenawaranJastip } from "./types";
import { KuotaTenggat } from "./KuotaTenggat";
import { StatusPill } from "./StatusJastip";

/** Kartu penawaran Open Jastip di katalog. Guest boleh melihat tanpa login. */
export function KartuJastip({ penawaran }: { penawaran: PenawaranJastip }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment-3 shadow-hard">
      <div className="flex h-[112px] items-center justify-center border-b-2 border-kongsi-ink bg-kongsi-indigo">
        <span aria-hidden="true" className="text-[52px] leading-none">
          {penawaran.fotoEmoji}
        </span>
        <span className="ml-3 max-w-[120px] text-[10px] font-bold leading-tight text-kongsi-parchment-2">
          Foto contoh · privat
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            <span className="rounded-[3px] border-[1.5px] border-kongsi-ink bg-kongsi-parchment px-2 py-[2px] text-[10px] font-bold text-kongsi-indigo">
              {penawaran.jalur === "open" ? "Open Jastip" : "Minta Titip"}
            </span>
            <StatusPill status={penawaran.status} />
          </div>
          <span className="shrink-0 text-[10px] font-bold text-kongsi-ink-soft">
            versi {penawaran.versi}
          </span>
        </div>

        <div>
          <h3 className="font-fraunces text-xl font-black leading-tight text-kongsi-indigo">
            {penawaran.judul}
          </h3>
          <p className="mt-1 text-[12px] text-kongsi-ink-soft">
            {penawaran.event} · {penawaran.lokasi}
          </p>
        </div>

        <KuotaTenggat
          kuota={penawaran.kuota}
          terisi={penawaran.terisi}
          tenggat={penawaran.tenggatSlot}
        />

        <div className="mt-auto flex items-end justify-between gap-3 pt-1">
          <div>
            <div className="text-[10px] font-bold text-kongsi-ink-soft">
              Estimasi Dana Jastip · belum final
            </div>
            <div className="font-fraunces text-lg font-black text-kongsi-grenadine-dark">
              {formatDana(hitungEstimasi(penawaran.rincian))}
            </div>
          </div>
          <Link
            href={`/jastiper/${penawaran.id}`}
            className={cn(
              "rounded-[3px] border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-2 text-[13px] font-bold text-kongsi-parchment no-underline shadow-hard-sm",
              "transition-transform hover:translate-x-[2px] hover:translate-y-[2px]",
            )}
          >
            Lihat
          </Link>
        </div>
      </div>
    </article>
  );
}
