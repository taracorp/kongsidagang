"use client";

import { useState, type ChangeEvent } from "react";
import { KongsiButton } from "@/components/kongsi/KongsiButton";
import { cn } from "@/lib/utils";
import { BUTUH_KEPUTUSAN_TARA, KONSTANTA, tampilNilai } from "./konstanta";
import type { MetodeSerah } from "./types";

/**
 * PRD §7 — serah terima dua pihak ATAU resi manual. Satu konfirmasi tidak mencairkan dana.
 * Sengketa membekukan pencairan sampai putusan Admin Sengketa. Sandbox tanpa uang nyata.
 */
export function SerahTerima({ orderId }: { orderId: string }) {
  const [metode, setMetode] = useState<MetodeSerah>("dua_pihak");
  const [konfJastiper, setKonfJastiper] = useState(false);
  const [konfPemesan, setKonfPemesan] = useState(false);
  const [resi, setResi] = useState("");
  const [fotoResi, setFotoResi] = useState("");
  const [sengketa, setSengketa] = useState(false);
  const [formSengketa, setFormSengketa] = useState(false);
  const [alasanSengketa, setAlasanSengketa] = useState("");
  const [fotoSengketa, setFotoSengketa] = useState("");

  const selesai =
    metode === "dua_pihak"
      ? konfJastiper && konfPemesan
      : konfPemesan;
  const payoutDibekukan = sengketa;

  function pilihFoto(e: ChangeEvent<HTMLInputElement>, set: (v: string) => void) {
    set(e.target.files?.[0]?.name ?? "");
  }

  return (
    <div className="space-y-4">
      <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
        <h3 className="mb-1 font-fraunces text-lg font-black text-kongsi-indigo">Serah terima</h3>
        <p className="mb-3 text-[12px] leading-snug text-kongsi-ink-soft">
          Pilih satu metode. Status selesai hanya setelah dua pihak setuju (atau resi manual tanpa komplain).
        </p>

        <div className="mb-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Metode serah terima">
          {(
            [
              { id: "dua_pihak", label: "Dua pihak", emoji: "🤝" },
              { id: "resi_manual", label: "Resi manual", emoji: "📦" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={metode === m.id}
              onClick={() => setMetode(m.id)}
              className={cn(
                "rounded-[3px] border-2 border-kongsi-ink px-3 py-2 text-[13px] font-bold",
                metode === m.id
                  ? "bg-kongsi-grenadine text-kongsi-parchment shadow-hard-sm"
                  : "bg-kongsi-parchment-3 text-kongsi-ink",
              )}
            >
              <span aria-hidden="true">{m.emoji}</span> {m.label}
            </button>
          ))}
        </div>

        {metode === "dua_pihak" ? (
          <div className="rounded-[4px] border-2 border-kongsi-ink bg-kongsi-beeswax px-4 py-3 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wide">Kode titipan yang sama untuk kedua pihak</div>
            <div className="font-fraunces text-2xl font-black tracking-[3px] text-kongsi-ink">
              {orderId.replace(/\D/g, "") || "1042"}-4821
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[12px] font-bold" htmlFor="nomor-resi">
                Nomor resi
              </label>
              <input
                id="nomor-resi"
                inputMode="numeric"
                value={resi}
                onChange={(e) => setResi(e.target.value)}
                placeholder="Nomor resi manual"
                className="w-full rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[13px] focus:outline-2 focus:outline-kongsi-grenadine"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-bold" htmlFor="foto-resi">
                Foto resi
              </label>
              <input
                id="foto-resi"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => pilihFoto(e, setFotoResi)}
                className="block w-full text-[11px] file:mr-2 file:rounded-[3px] file:border-2 file:border-kongsi-ink file:bg-kongsi-parchment-2 file:px-2 file:py-1 file:font-bold"
              />
              {fotoResi ? <p className="mt-1 text-[11px] text-kongsi-ok">✓ {fotoResi}</p> : null}
            </div>
            <p className="rounded-[4px] border-[1.5px] border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[11px]">
              Konfirmasi otomatis setelah{" "}
              <b className="text-kongsi-bad">
                {tampilNilai(KONSTANTA.HARI_KONFIRMASI_RESI, "hari")} · {BUTUH_KEPUTUSAN_TARA}
              </b>{" "}
              tanpa komplain. Pemesan mendapat Kabar saat resi diinput.
            </p>
          </div>
        )}
      </section>

      <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-4">
        <h4 className="mb-3 font-fraunces text-base font-black text-kongsi-indigo">Konfirmasi</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setKonfJastiper(!konfJastiper)}
            disabled={metode === "resi_manual" || sengketa}
            className={cn(
              "rounded-[3px] border-2 border-kongsi-ink px-3 py-3 text-left text-[13px] font-bold disabled:cursor-not-allowed disabled:opacity-50",
              konfJastiper ? "bg-kongsi-sage shadow-hard-sm" : "bg-kongsi-parchment",
            )}
          >
            {konfJastiper ? "✓" : "○"} Jastiper sudah serahkan
          </button>
          <button
            type="button"
            onClick={() => setKonfPemesan(!konfPemesan)}
            disabled={sengketa}
            className={cn(
              "rounded-[3px] border-2 border-kongsi-ink px-3 py-3 text-left text-[13px] font-bold disabled:cursor-not-allowed disabled:opacity-50",
              konfPemesan ? "bg-kongsi-sage shadow-hard-sm" : "bg-kongsi-parchment",
            )}
          >
            {konfPemesan ? "✓" : "○"} Pemesan sudah terima
            {metode === "resi_manual" ? " (atau auto-confirm)" : ""}
          </button>
        </div>

        {metode === "resi_manual" && resi && !konfPemesan ? (
          <KongsiButton
            variant="gold"
            block
            className="mt-3"
            onClick={() => setKonfPemesan(true)}
          >
            Simulasikan auto-confirm (sandbox)
          </KongsiButton>
        ) : null}

        {selesai && !sengketa ? (
          <div role="status" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-sage px-3 py-2 text-[13px] font-bold">
            Kedua pihak selesai. Dana Jastip siap dicairkan ke rekening Jastiper via Transfer Keluar.
          </div>
        ) : null}
      </section>

      <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-fraunces text-base font-black text-kongsi-indigo">Pencairan Dana Jastip</h4>
          <span
            className={cn(
              "rounded-full border-[1.5px] border-kongsi-ink px-3 py-1 text-[10px] font-black",
              payoutDibekukan
                ? "bg-kongsi-bad text-kongsi-parchment"
                : selesai
                  ? "bg-kongsi-sage text-kongsi-ink"
                  : "bg-kongsi-beeswax text-kongsi-ink",
            )}
          >
            {payoutDibekukan ? "DITAHAN — SENGKETA" : selesai ? "SIAP DICAIRKAN" : "MASIH DITAHAN"}
          </span>
        </div>
        <p className="text-[12px] leading-snug text-kongsi-ink-soft">
          Biaya Transfer Keluar:{" "}
          <b className="text-kongsi-bad">
            {tampilNilai(KONSTANTA.BIAYA_TRANSFER)} · {BUTUH_KEPUTUSAN_TARA}
          </b>
          . Satu pencairan per pesanan, hanya setelah selesai dan tanpa hold.
        </p>

        {!formSengketa && !sengketa ? (
          <button
            type="button"
            onClick={() => setFormSengketa(true)}
            className="mt-3 rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment-2 px-4 py-2 text-[13px] font-bold"
          >
            Buka sengketa
          </button>
        ) : null}

        {formSengketa && !sengketa ? (
          <div className="mt-3 space-y-2">
            <label className="block text-[12px] font-bold" htmlFor="alasan-sengketa">
              Alasan sengketa (wajib)
            </label>
            <textarea
              id="alasan-sengketa"
              rows={2}
              value={alasanSengketa}
              onChange={(e) => setAlasanSengketa(e.target.value)}
              className="w-full rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[13px]"
            />
            <label className="block text-[12px] font-bold" htmlFor="foto-sengketa">
              Foto bukti (wajib)
            </label>
            <input
              id="foto-sengketa"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => pilihFoto(e, setFotoSengketa)}
              className="block w-full text-[11px] file:mr-2 file:rounded-[3px] file:border-2 file:border-kongsi-ink file:bg-kongsi-parchment-2 file:px-2 file:py-1 file:font-bold"
            />
            <KongsiButton
              block
              disabled={!alasanSengketa.trim() || !fotoSengketa}
              onClick={() => setSengketa(true)}
            >
              Kirim sengketa & bekukan pencairan
            </KongsiButton>
          </div>
        ) : null}

        {sengketa ? (
          <div role="status" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-bad px-3 py-2 text-[12px] font-bold text-kongsi-parchment">
            Sengketa dibuka. Pencairan DIBEKUKAN sampai Admin Sengketa memutus (sah/batal + pihak bersalah + alasan). Admin tidak boleh memutus pesanan miliknya sendiri. Eskalasi ke Ketua:{" "}
            {tampilNilai(KONSTANTA.HARI_ESCALASI, "hari")} · {BUTUH_KEPUTUSAN_TARA}
          </div>
        ) : null}
      </section>
    </div>
  );
}
