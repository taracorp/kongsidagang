"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  siapkanDuaPihakAction,
  konfirmasiSerahAction,
  inputResiAction,
  bukaSengketaAction,
} from "@/app/actions/jastiper";

type Aksi = (form: FormData) => Promise<{ error: string | null; data?: unknown }>;
const input = "w-full rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-2 text-sm";
const tombol = "rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-2 text-sm font-bold text-kongsi-parchment shadow-hard disabled:opacity-50";

export function SerahTerimaNyata({ orderId, peran, mode, status }: {
  orderId: string;
  peran: string;
  mode: string | null;
  status: string;
}) {
  const router = useRouter();
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);

  async function kirim(e: FormEvent<HTMLFormElement>, aksi: Aksi, sukses: string) {
    e.preventDefault();
    if (sibuk) return;
    setSibuk(true);
    setPesan(null);
    const form = new FormData(e.currentTarget);
    form.set("order_id", orderId);
    form.set("idem", crypto.randomUUID());
    try {
      const hasil = await aksi(form);
      setPesan(hasil.error || sukses);
      if (!hasil.error) router.refresh();
    } catch {
      setPesan("Aksi gagal. Silakan coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  return (
    <div className="space-y-5">
      {status === "menunggu_serah_terima" && !mode && peran === "jastiper" && <>
        <form onSubmit={(e) => kirim(e, siapkanDuaPihakAction, "Kode serah terima tersimpan.")} className="space-y-3 rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
          <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Serah langsung</h2>
          <p className="text-xs text-kongsi-ink-soft">Buat kode 6–32 karakter berisi huruf dan angka. Sampaikan langsung kepada pemesan saat barang diserahkan.</p>
          <input name="kode" aria-label="Kode serah terima" minLength={6} maxLength={32} required className={input} />
          <button disabled={sibuk} className={tombol}>Siapkan kode</button>
        </form>
        <form onSubmit={(e) => kirim(e, inputResiAction, "Resi tersimpan.")} className="space-y-3 rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
          <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Kirim dengan resi</h2>
          <input name="resi" aria-label="Nomor resi" placeholder="Nomor resi" required className={input} />
          <input name="resi_foto" aria-label="Foto resi" type="file" accept="image/*" capture="environment" required className={input} />
          <button disabled={sibuk} className={tombol}>Simpan resi</button>
        </form>
      </>}

      {status === "menunggu_serah_terima" && mode && (mode === "dua_pihak" || peran === "pemesan") &&
        <form onSubmit={(e) => kirim(e, konfirmasiSerahAction, "Konfirmasi diterima.")} className="space-y-3 rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
          <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Konfirmasi penerimaan</h2>
          {mode === "dua_pihak" && <input name="kode" aria-label="Kode serah terima" placeholder="Kode dari Jastiper" required className={input} />}
          <button disabled={sibuk} className={tombol}>Konfirmasi serah terima</button>
        </form>}

      {(status === "menunggu_serah_terima" || status === "selesai") &&
        <form onSubmit={(e) => kirim(e, bukaSengketaAction, "Sengketa telah diajukan.")} className="space-y-3 rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-4">
          <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Laporkan masalah</h2>
          <textarea name="alasan" aria-label="Alasan sengketa" placeholder="Jelaskan masalah barang atau serah terima" required className={input} />
          <input name="foto" aria-label="Foto bukti sengketa" type="file" accept="image/*" capture="environment" required className={input} />
          <button disabled={sibuk} className={tombol}>Ajukan sengketa</button>
        </form>}
      {pesan && <p role="status" className="rounded border-2 border-kongsi-ink bg-kongsi-beeswax p-3 text-sm">{pesan}</p>}
    </div>
  );
}
