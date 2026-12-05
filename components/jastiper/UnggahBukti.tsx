"use client";

import { useEffect, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { KongsiButton } from "@/components/kongsi/KongsiButton";
import { cn } from "@/lib/utils";
import { unggahBuktiAction } from "@/app/actions/jastiper";
import { KONSTANTA, tampilNilai } from "./konstanta";

type Sukses = { id: string; hashFile: string; status: "baru" | "sudah" };

/**
 * Bukti Beli diambil dari kamera, diproses & disimpan DI SERVER (storage privat), belum dipublikasikan (PRD §6).
 * Klien hanya mengirim berkas asli; hash & EXIF ditentukan server. Tidak ada URL /uploads publik.
 */
export function UnggahBukti({
  orderId,
  versi,
  jastiperId = "jastiper-sandbox",
}: {
  orderId: string;
  versi: number;
  jastiperId?: string;
}) {
  const [pratinjau, setPratinjau] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [nama, setNama] = useState("");
  const [lokasi, setLokasi] = useState("");
  const [galat, setGalat] = useState<string | null>(null);
  const [sukses, setSukses] = useState<Sukses | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    return () => {
      if (pratinjau) URL.revokeObjectURL(pratinjau);
    };
  }, [pratinjau]);

  function pilihFoto(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (pratinjau) URL.revokeObjectURL(pratinjau);
    setPratinjau(URL.createObjectURL(f));
    setFile(f);
    setNama(f.name);
    setGalat(null);
    setSukses(null);
  }

  function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) {
      setGalat("Pilih foto Bukti Beli dulu.");
      return;
    }
    const fd = new FormData();
    fd.set("order_id", orderId);
    fd.set("kota", lokasi.trim());
    fd.set("idem", `bukti-${orderId}-${crypto.randomUUID?.() ?? Date.now()}`);
    fd.set("foto", file);

    startTransition(async () => {
      const r = await unggahBuktiAction(fd);
      if (r.error) {
        setGalat(r.error);
        setSukses(null);
        return;
      }
      setGalat(null);
      setSukses({
        id: r.data!.id,
        hashFile: r.data!.hash_file,
        status: r.data!.status,
      });
      setFile(null);
      setNama("");
      formRef.current?.reset();
    });
  }

  return (
    <form ref={formRef} onSubmit={kirim} className="space-y-4">
      <div className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
        <h3 className="mb-1 font-fraunces text-lg font-black text-kongsi-indigo">Ambil Bukti Beli</h3>
        <p className="mb-3 text-[12px] leading-snug text-kongsi-ink-soft">
          Foto diambil lewat kamera. Berkas diproses di server: EXIF/GPS dibuang, lalu disimpan di storage privat.
          Tidak diunggah ke ruang publik.
        </p>

        <label className="block cursor-pointer rounded-[6px] border-2 border-dashed border-kongsi-olive bg-kongsi-parchment-3 px-4 py-6 text-center">
          <span aria-hidden="true" className="block text-[30px]">📷</span>
          <span className="mt-1 block text-[13px] font-bold text-kongsi-indigo">
            {nama ? "Ganti foto bukti" : "Buka kamera"}
          </span>
          <span className="block text-[11px] text-kongsi-ink-soft">Kamera, bukan galeri sembarangan</span>
          <input
            type="file"
            name="foto"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={pilihFoto}
            className="mt-3 block w-full text-[11px] text-kongsi-ink-soft file:mr-2 file:rounded-[3px] file:border-2 file:border-kongsi-ink file:bg-kongsi-beeswax file:px-2 file:py-1 file:text-[11px] file:font-bold"
          />
        </label>

        {pratinjau ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={pratinjau}
            alt="Pratinjau Bukti Beli (privat)"
            className="mt-3 h-40 w-full rounded-[4px] border-2 border-kongsi-ink object-cover"
          />
        ) : (
          <div className="mt-3 flex h-28 items-center justify-center rounded-[4px] border-2 border-dashed border-kongsi-ink-soft bg-kongsi-parchment-2 text-[12px] text-kongsi-ink-soft">
            Belum ada foto. Ambil Bukti Beli sebelum tenggat.
          </div>
        )}

        <div className="mt-3">
          <label className="mb-1 block text-[12px] font-bold" htmlFor="lokasi-bukti">
            Lokasi (opsional, kota/provinsi saja)
          </label>
          <input
            id="lokasi-bukti"
            type="text"
            value={lokasi}
            onChange={(e) => setLokasi(e.target.value)}
            placeholder="Contoh: Bukittinggi, Sumatera Barat"
            className="w-full rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[13px] focus:outline-2 focus:outline-kongsi-grenadine"
          />
          <p className="mt-1 text-[11px] font-bold text-kongsi-bad">
            Lat/long presisi dilarang. Isi deklaratif maksimal kota/provinsi.
          </p>
        </div>
      </div>

      <div className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="rounded-full border-[1.5px] border-kongsi-ink bg-kongsi-beeswax px-3 py-1 text-[11px] font-black">
            Bukti privat — belum dipublikasikan
          </span>
        </div>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-2">
          <div className="flex justify-between gap-2 border-b border-kongsi-parchment-2 py-1">
            <dt className="text-kongsi-ink-soft">order_id</dt>
            <dd className="font-bold">{orderId}</dd>
          </div>
          <div className="flex justify-between gap-2 border-b border-kongsi-parchment-2 py-1">
            <dt className="text-kongsi-ink-soft">offer_version</dt>
            <dd className="font-bold">v{versi}</dd>
          </div>
          <div className="flex justify-between gap-2 border-b border-kongsi-parchment-2 py-1">
            <dt className="text-kongsi-ink-soft">captured_at (server)</dt>
            <dd className="text-right font-bold">{sukses ? "dicatat server" : "—"}</dd>
          </div>
          <div className="flex justify-between gap-2 border-b border-kongsi-parchment-2 py-1">
            <dt className="text-kongsi-ink-soft">jastiper_id</dt>
            <dd className="font-bold">{jastiperId}</dd>
          </div>
          <div className="flex justify-between gap-2 border-b border-kongsi-parchment-2 py-1">
            <dt className="text-kongsi-ink-soft">hash_file (server)</dt>
            <dd className="break-all text-right font-bold">{sukses?.hashFile ?? "—"}</dd>
          </div>
          <div className="flex justify-between gap-2 border-b border-kongsi-parchment-2 py-1">
            <dt className="text-kongsi-ink-soft">lokasi</dt>
            <dd className="text-right font-bold">{lokasi || "tidak diisi"}</dd>
          </div>
        </dl>

        <ul className="mt-3 space-y-1 text-[11px] leading-snug text-kongsi-ink-soft">
          <li>✓ EXIF (GPS, perangkat, serial) dibuang di server sebelum disimpan.</li>
          <li>✓ Disimpan di storage privat, bukan CDN publik.</li>
          <li>✓ Tampil ke pemesan & Admin Sengketa lewat route terotorisasi + audit.</li>
          <li>✓ Tidak ada tombol bagikan ke publik.</li>
          <li>
            ⛔ Retensi & penghapusan: {tampilNilai(KONSTANTA.RETENSI_FOTO_HARI, "hari")}
          </li>
        </ul>
      </div>

      <KongsiButton block type="submit" disabled={!file || pending}>
        {pending ? "Memproses & menyimpan…" : "Simpan Bukti"}
      </KongsiButton>

      {galat ? (
        <div
          role="alert"
          className="rounded-[4px] border-2 border-kongsi-ink bg-kongsi-bad px-4 py-3 text-[13px] font-bold text-kongsi-parchment"
        >
          {galat}
        </div>
      ) : null}

      {sukses ? (
        <div
          role="status"
          className={cn(
            "rounded-[4px] border-2 border-kongsi-ink bg-kongsi-sage px-4 py-3 text-[13px] font-bold text-kongsi-ink",
          )}
        >
          {sukses.status === "sudah"
            ? "Bukti yang sama sudah tersimpan sebelumnya. Tidak ada duplikat."
            : "Bukti Beli tersimpan di storage privat. Status berubah ke Menunggu serah terima."}{" "}
          <a
            href={`/api/jastiper/bukti/${sukses.id}`}
            className="text-kongsi-grenadine-dark underline"
            target="_blank"
            rel="noreferrer"
          >
            Lihat bukti (terotorisasi)
          </a>
        </div>
      ) : null}
    </form>
  );
}
