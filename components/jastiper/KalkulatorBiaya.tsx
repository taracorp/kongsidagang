"use client";

import { cn } from "@/lib/utils";
import {
  adaYangTBD,
  BUTUH_KEPUTUSAN_TARA,
  formatDana,
  hitungEstimasi,
} from "./konstanta";
import type { RincianBiaya } from "./types";
import { CatatanTBD } from "./CatatanTBD";

type KunciOpsional = Exclude<keyof RincianBiaya, "hargaBarang">;

const BARIS: Array<{
  kunci: KunciOpsional;
  label: string;
  keterangan: string;
}> = [
  {
    kunci: "jasaJastiper",
    label: "Jasa Jastiper",
    keterangan: "Margin Jastiper — aturan belum diputus",
  },
  {
    kunci: "biayaLayanan",
    label: "Biaya Layanan",
    keterangan: "Biaya platform Kongsi",
  },
  {
    kunci: "ongkir",
    label: "Ongkir / biaya kirim",
    keterangan: "Bila pakai kurir — provider belum diputus",
  },
  {
    kunci: "biayaPembayaran",
    label: "Biaya pembayaran",
    keterangan: "DOKU + gross-up PPN bila KONGSI_PKP",
  },
];

function BarisTampil({ label, nilai, keterangan }: { label: string; nilai: number | null; keterangan?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-[6px] text-[13px]">
      <div className="min-w-0">
        <div className="font-bold text-kongsi-ink">{label}</div>
        {keterangan ? (
          <div className="text-[11px] leading-snug text-kongsi-ink-soft">{keterangan}</div>
        ) : null}
      </div>
      <div className={cn("shrink-0 text-right font-bold", nilai == null && "text-kongsi-bad")}>
        {nilai == null ? BUTUH_KEPUTUSAN_TARA : formatDana(nilai)}
      </div>
    </div>
  );
}

/**
 * Kalkulator Biaya wajib di kedua jalur (PRD §4.3).
 * Mode "edit" dipakai Jastiper / pemesan saat menyusun penawaran.
 */
export function KalkulatorBiaya({
  rincian,
  mode = "tampil",
  onChange,
  judul = "Kalkulator Biaya",
}: {
  rincian: RincianBiaya;
  mode?: "tampil" | "edit";
  onChange?: (r: RincianBiaya) => void;
  judul?: string;
}) {
  const belumFinal = adaYangTBD(rincian);

  function ubah(kunci: keyof RincianBiaya, teks: string) {
    if (!onChange) return;
    const bersih = teks.replace(/[^\d]/g, "");
    onChange({ ...rincian, [kunci]: bersih === "" ? null : Number(bersih) });
  }

  return (
    <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-fraunces text-lg font-black text-kongsi-indigo">{judul}</h3>
        {belumFinal ? <CatatanTBD compact /> : null}
      </div>

      <div className="divide-y divide-kongsi-parchment-2 border-y border-kongsi-parchment-2">
        <BarisTampil label="Harga barang (snapshot)" nilai={rincian.hargaBarang} />

        {BARIS.map(({ kunci, label, keterangan }) =>
          mode === "edit" ? (
            <div key={kunci} className="py-[7px]">
              <label className="mb-[4px] block text-[13px] font-bold text-kongsi-ink" htmlFor={`biaya-${kunci}`}>
                {label}
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-bold text-kongsi-ink-soft">Rp</span>
                <input
                  id={`biaya-${kunci}`}
                  inputMode="numeric"
                  type="text"
                  value={rincian[kunci] ?? ""}
                  onChange={(e) => ubah(kunci, e.target.value)}
                  placeholder={BUTUH_KEPUTUSAN_TARA}
                  className="w-full rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[13px] font-bold text-kongsi-ink placeholder:text-[11px] placeholder:text-kongsi-bad focus:outline-2 focus:outline-kongsi-grenadine"
                />
              </div>
              <p className="mt-[3px] text-[11px] leading-snug text-kongsi-ink-soft">{keterangan}</p>
            </div>
          ) : (
            <BarisTampil key={kunci} label={label} nilai={rincian[kunci]} keterangan={keterangan} />
          ),
        )}
      </div>

      <div className="mt-3 flex items-end justify-between gap-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-beeswax px-3 py-3">
        <div>
          <div className="text-[11px] font-black uppercase tracking-wide text-kongsi-ink">
            Estimasi Dana Jastip
          </div>
          <div className="text-[11px] text-kongsi-ink-soft">
            {belumFinal ? "Belum final — angka platform menunggu keputusan" : "Dihitung sistem, bukan input user"}
          </div>
        </div>
        <div className="shrink-0 font-fraunces text-xl font-black text-kongsi-ink">
          {formatDana(hitungEstimasi(rincian))}
        </div>
      </div>

      {belumFinal && mode === "tampil" ? (
        <div className="mt-3">
          <CatatanTBD />
        </div>
      ) : null}
    </section>
  );
}
