"use client";

import { useState } from "react";
import { KongsiButton } from "@/components/kongsi/KongsiButton";
import { cn } from "@/lib/utils";
import { formatDana } from "./konstanta";
import type { RincianBiaya } from "./types";

/**
 * Gerbang keras harga naik (PRD §5.2):
 * persetujuan DAN pembayaran tambahan harus lunas sebelum sedang_membeli.
 * Sandbox: pembayaran tambahan hanya simulasi lokal.
 */
export function KonfirmasiHargaNaik({
  lama,
  baru,
  alasan,
  onLanjut,
}: {
  lama: RincianBiaya;
  baru: RincianBiaya;
  alasan: string;
  onLanjut?: () => void;
}) {
  const [selisihDibayar, setSelisihDibayar] = useState(false);
  const [setuju, setSetuju] = useState(false);
  const [tolak, setTolak] = useState(false);

  const totalLama = lama.hargaBarang + (lama.jasaJastiper ?? 0) + (lama.biayaLayanan ?? 0) + (lama.ongkir ?? 0) + (lama.biayaPembayaran ?? 0);
  const totalBaru = baru.hargaBarang + (baru.jasaJastiper ?? 0) + (baru.biayaLayanan ?? 0) + (baru.ongkir ?? 0) + (baru.biayaPembayaran ?? 0);
  const tambah = Math.max(0, totalBaru - totalLama);
  const turun = Math.max(0, totalLama - totalBaru);
  const lunas = selisihDibayar || tambah === 0;
  const bisaLanjut = setuju && lunas && !tolak;

  return (
    <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      <div className="mb-3 flex items-center gap-2">
        <span aria-hidden="true" className="text-[22px]">⚠️</span>
        <h3 className="font-fraunces text-lg font-black text-kongsi-indigo">Ada perubahan harga</h3>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3">
        <div className="rounded-[4px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-3">
          <div className="text-[10px] font-bold text-kongsi-ink-soft">Snapshot disetujui</div>
          <div className="font-fraunces text-base font-black text-kongsi-indigo">{formatDana(totalLama)}</div>
        </div>
        <div className="rounded-[4px] border-2 border-kongsi-ink bg-kongsi-beeswax p-3">
          <div className="text-[10px] font-bold text-kongsi-ink-soft">Versi baru</div>
          <div className="font-fraunces text-base font-black text-kongsi-ink">{formatDana(totalBaru)}</div>
        </div>
      </div>

      <div className="mb-3 rounded-[4px] border-[1.5px] border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[12px]">
        <b>Alasan Jastiper (wajib):</b> {alasan}
        {!alasan ? <span className="text-kongsi-bad"> — alasan belum diisi</span> : null}
      </div>

      {tambah > 0 ? (
        <p className="mb-3 text-[13px] font-bold text-kongsi-grenadine-dark">
          Perlu bayar tambahan {formatDana(tambah)} sebelum barang dibeli.
        </p>
      ) : null}
      {turun > 0 ? (
        <p className="mb-3 text-[13px] font-bold text-kongsi-ok">
          Harga turun {formatDana(turun)}. Selisih kembali ke Dana Jastip pemesan lewat refund.
        </p>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-[4px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-3">
          <label className="mb-2 flex items-start gap-2 text-[13px] font-bold">
            <input
              type="checkbox"
              checked={setuju}
              onChange={(e) => {
                setSetuju(e.target.checked);
                setTolak(false);
              }}
              className="mt-[3px] h-4 w-4 accent-kongsi-grenadine"
            />
            Saya setuju dengan harga versi baru
          </label>
          <label className="flex items-start gap-2 text-[13px] font-bold">
            <input
              type="checkbox"
              checked={selisihDibayar}
              disabled={!setuju || tambah === 0}
              onChange={(e) => setSelisihDibayar(e.target.checked)}
              className="mt-[3px] h-4 w-4 accent-kongsi-grenadine"
            />
            Tambahan lunas (sandbox)
          </label>
          <p className="mt-2 text-[11px] leading-snug text-kongsi-ink-soft">
            Memakai idempotency_key yang sama dengan pesanan. Dana tambahan masuk Dana Jastip, bukan alur lain.
          </p>
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-3">
          <KongsiButton
            block
            disabled={!setuju || tolak}
            onClick={() => setSelisihDibayar(true)}
          >
            Setuju & bayar tambahan
          </KongsiButton>
          <KongsiButton
            variant="ghost"
            block
            onClick={() => {
              setTolak(true);
              setSetuju(false);
              setSelisihDibayar(false);
            }}
          >
            Tolak & refund penuh
          </KongsiButton>
        </div>
      </div>

      <button
        type="button"
        disabled={!bisaLanjut}
        onClick={onLanjut}
        className={cn(
          "mt-3 w-full rounded-[3px] border-2 border-kongsi-ink px-4 py-2 text-[13px] font-bold",
          bisaLanjut
            ? "cursor-pointer bg-kongsi-grenadine text-kongsi-parchment shadow-hard-sm transition-transform hover:translate-x-[2px] hover:translate-y-[2px]"
            : "cursor-not-allowed bg-kongsi-parchment-2 text-kongsi-ink-soft",
        )}
      >
        {bisaLanjut ? "Lanjut ke Siap dibeli" : "Mulai beli (terkunci sampai tambahan lunas)"}
      </button>

      {tolak ? (
        <div role="status" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-sage px-3 py-2 text-[13px] font-bold">
          Penawaran ditolak. Dana Jastip dikembalikan penuh; pesanan batal.
        </div>
      ) : null}
      {bisaLanjut ? (
        <div role="status" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-sage px-3 py-2 text-[13px] font-bold">
          Tambahan lunas di sandbox. Status kembali ke Siap dibeli.
        </div>
      ) : null}
    </section>
  );
}
