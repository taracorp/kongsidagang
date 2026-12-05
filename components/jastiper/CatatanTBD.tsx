import { BUTUH_KEPUTUSAN_TARA, CATATAN_BLOCKER } from "./konstanta";

/** Penanda visual untuk angka/blocker yang belum diputus Tara. */
export function CatatanTBD({
  compact = false,
  daftar,
}: {
  compact?: boolean;
  daftar?: string[];
}) {
  if (compact) {
    return (
      <span className="inline-block rounded-[3px] border-[1.5px] border-kongsi-beeswax-dark bg-kongsi-parchment-2 px-2 py-[2px] text-[10px] font-bold text-kongsi-ink-soft">
        ⛔ {BUTUH_KEPUTUSAN_TARA}
      </span>
    );
  }

  const items = daftar ?? CATATAN_BLOCKER;
  return (
    <aside className="rounded-[6px] border-2 border-dashed border-kongsi-beeswax-dark bg-kongsi-parchment-2 px-4 py-3">
      <p className="text-[12px] font-black text-kongsi-ink">
        ⛔ {BUTUH_KEPUTUSAN_TARA}
      </p>
      <p className="mt-1 text-[12px] leading-snug text-kongsi-ink-soft">
        Angka di layar ini masih estimasi. Belum ada pembayaran nyata — ini prototipe sandbox.
      </p>
      <ul className="mt-2 list-inside list-disc text-[11px] leading-snug text-kongsi-ink-soft">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </aside>
  );
}
