import { Pill } from "@/components/kongsi/Pill";
import { cn } from "@/lib/utils";
import { STATUS, URUTAN_STATUS } from "./konstanta";
import type { RiwayatItem, StatusJastip } from "./types";

export function StatusPill({ status }: { status: StatusJastip }) {
  const s = STATUS[status];
  return <Pill variant={s.tone}>{s.label}</Pill>;
}

/** Linimasa status. Status batal/sengketa ditampilkan sebagai catatan tersendiri. */
export function LinimasaStatus({
  status,
  riwayat,
}: {
  status: StatusJastip;
  riwayat: RiwayatItem[];
}) {
  const index = URUTAN_STATUS.indexOf(status);
  const diLuarJalur = index === -1;
  const selesai = status === "selesai";

  return (
    <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      <h3 className="mb-3 font-fraunces text-lg font-black text-kongsi-indigo">Perjalanan titipan</h3>

      {diLuarJalur ? (
        <div
          className={cn(
            "mb-4 rounded-[4px] border-2 border-kongsi-ink px-3 py-2 text-[13px] font-bold",
            status === "sengketa"
              ? "bg-kongsi-grenadine text-kongsi-parchment"
              : "bg-kongsi-parchment-2 text-kongsi-ink",
          )}
        >
          {STATUS[status].label}
        </div>
      ) : null}

      <ol className="ml-[5px] border-l-[2px] border-kongsi-ink-soft pl-5">
        {URUTAN_STATUS.map((s, i) => {
          const aktif = !diLuarJalur && i === index;
          const lewat = !diLuarJalur && i < index;
          const tercapai = aktif || lewat || (selesai && i === URUTAN_STATUS.length - 1);
          return (
            <li key={s} className="relative pb-4 last:pb-0">
              <span
                className={cn(
                  "absolute -left-[28px] top-[3px] flex h-[15px] w-[15px] items-center justify-center rounded-full border-2 border-kongsi-ink",
                  aktif ? "bg-kongsi-grenadine" : lewat ? "bg-kongsi-sage" : "bg-kongsi-parchment-3",
                )}
                aria-hidden="true"
              />
              <div className={cn("text-[13px]", tercapai ? "font-bold text-kongsi-ink" : "text-kongsi-ink-soft")}>
                {STATUS[s].label}
              </div>
              {aktif ? <div className="text-[11px] text-kongsi-grenadine-dark">Tahap saat ini</div> : null}
            </li>
          );
        })}
      </ol>

      {riwayat.length ? (
        <div className="mt-4 border-t border-kongsi-parchment-2 pt-3">
          <h4 className="mb-2 text-[11px] font-black uppercase tracking-wide text-kongsi-ink-soft">
            Catatan aktivitas
          </h4>
          <ul className="space-y-2">
            {riwayat.map((r) => (
              <li key={`${r.label}-${r.waktu}`} className="text-[12px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("font-bold", r.tone === "bahaya" && "text-kongsi-bad")}>{r.label}</span>
                  <span className="shrink-0 text-[10px] text-kongsi-ink-soft">{r.waktu}</span>
                </div>
                {r.keterangan ? (
                  <div className="text-[11px] leading-snug text-kongsi-ink-soft">{r.keterangan}</div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
