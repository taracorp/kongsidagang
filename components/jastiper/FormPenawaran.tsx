"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { buatOpenJastipAction, kirimPenawaranAction, simpanDraftMintaTitipAction } from "@/app/actions/jastiper";
import type { JalurJastip } from "./types";

type Isi = {
  judul: string;
  kategori: string;
  lokasi: string;
  deskripsi: string;
  kuota: string;
  tenggat_slot: string;
  tenggat_event: string;
  harga_barang: string;
  jasa_jastiper: string;
  ongkir: string;
};
const KOSONG: Isi = {
  judul: "", kategori: "", lokasi: "", deskripsi: "", kuota: "1",
  tenggat_slot: "", tenggat_event: "", harga_barang: "", jasa_jastiper: "0", ongkir: "0",
};
const input = "w-full rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-sm";

export function FormPenawaran({ jalur, requestId }: { jalur: JalurJastip; requestId?: string }) {
  const router = useRouter();
  const [isi, setIsi] = useState<Isi>(KOSONG);
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);
  const [berhasil, setBerhasil] = useState(false);
  const kunci = `kongsi.jastiper.draft.${requestId ?? jalur}`;
  const minta = jalur === "minta";

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const tersimpan = localStorage.getItem(kunci);
      if (tersimpan) {
        const draft = { ...KOSONG, ...(JSON.parse(tersimpan) as Partial<Isi>) };
        timer = setTimeout(() => setIsi(draft), 0);
      }
    } catch { /* draft rusak diabaikan */ }
    return () => { if (timer) clearTimeout(timer); };
  }, [kunci]);

  function ubah(k: keyof Isi, v: string) { setIsi((lama) => ({ ...lama, [k]: v })); }
  function simpanDraft() {
    localStorage.setItem(kunci, JSON.stringify(isi));
    setBerhasil(true);
    setPesan("Draft tersimpan di browser ini. Pilih ulang foto saat mengirim.");
  }

  async function kirim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sibuk) return;
    setSibuk(true);
    setBerhasil(false);
    setPesan(null);
    const data = new FormData(e.currentTarget);
    try {
      data.set("tenggat_slot", new Date(isi.tenggat_slot).toISOString());
      data.set("tenggat_event", new Date(isi.tenggat_event).toISOString());
      if (requestId) data.set("request_id", requestId);
      const hasil = requestId ? await kirimPenawaranAction(data) : minta ? await simpanDraftMintaTitipAction(data) : await buatOpenJastipAction(data);
      if (hasil.error) {
        localStorage.setItem(kunci, JSON.stringify(isi));
        setPesan(hasil.error);
        return;
      }
      localStorage.removeItem(kunci);
      setBerhasil(true);
      if (hasil.data?.status === "menunggu_tinjauan") {
        setPesan(`Terkirim untuk pemeriksaan admin. Nomor: ${hasil.data.id}. Kamu mendapat kabar setelah diputus.`);
      } else if (!minta && !requestId && hasil.data?.id) router.push(`/jastiper/${hasil.data.id}`);
      else if (requestId) setPesan("Penawaran terkirim. Pemesan mendapat kabar untuk melihat dan mengambil slot.");
      else setPesan("Permintaan tersimpan dan tersedia untuk Jastiper. Nomor: " + hasil.data?.id);
    } catch {
      setPesan("Penawaran belum dapat dikirim. Silakan coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  const angka = (n: string) => Number(n) || 0;
  const estimasi = angka(isi.harga_barang) + angka(isi.jasa_jastiper) + angka(isi.ongkir) + 4_000;

  return (
    <form onSubmit={kirim} className="space-y-4 rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      <div>
        <label htmlFor="judul-jastip" className="block text-sm font-bold">{minta ? "Barang yang dicari" : "Judul penawaran"}</label>
        <input id="judul-jastip" name="judul" value={isi.judul} onChange={(e) => ubah("judul", e.target.value)} maxLength={160} required className={input} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="kategori-jastip" className="block text-sm font-bold">Kategori</label><input id="kategori-jastip" name="kategori" value={isi.kategori} onChange={(e) => ubah("kategori", e.target.value)} className={input} /></div>
        <div><label htmlFor="lokasi-jastip" className="block text-sm font-bold">Kota / lokasi</label><input id="lokasi-jastip" name="lokasi" value={isi.lokasi} onChange={(e) => ubah("lokasi", e.target.value)} required className={input} /></div>
      </div>
      <div><label htmlFor="deskripsi-jastip" className="block text-sm font-bold">Keterangan barang, ukuran, dan tempat</label><textarea id="deskripsi-jastip" name="deskripsi" value={isi.deskripsi} onChange={(e) => ubah("deskripsi", e.target.value)} rows={3} className={input} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="kuota-jastip" className="block text-sm font-bold">Kuota</label><input id="kuota-jastip" name="kuota" type="number" inputMode="numeric" min={1} value={isi.kuota} onChange={(e) => ubah("kuota", e.target.value)} required className={input} /></div>
        <div><label htmlFor="foto-jastip" className="block text-sm font-bold">Foto barang / referensi</label><input id="foto-jastip" name="foto" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required className={input} /><p className="mt-1 text-xs text-kongsi-ink-soft">Maksimal 5 MB. Metadata lokasi kamera dibuang.</p></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="slot-jastip" className="block text-sm font-bold">Batas ambil slot</label><input id="slot-jastip" name="tenggat_slot" type="datetime-local" value={isi.tenggat_slot} onChange={(e) => ubah("tenggat_slot", e.target.value)} required className={input} /></div>
        <div><label htmlFor="event-jastip" className="block text-sm font-bold">Jadwal belanja / event</label><input id="event-jastip" name="tenggat_event" type="datetime-local" value={isi.tenggat_event} onChange={(e) => ubah("tenggat_event", e.target.value)} required className={input} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label htmlFor="harga-jastip" className="block text-sm font-bold">{minta ? "Estimasi harga barang" : "Harga barang"}</label><input id="harga-jastip" name="harga_barang" type="number" inputMode="numeric" min={1} value={isi.harga_barang} onChange={(e) => ubah("harga_barang", e.target.value)} required className={input} /></div>
        <div><label htmlFor="jasa-jastip" className="block text-sm font-bold">Jasa Jastiper</label><input id="jasa-jastip" name="jasa_jastiper" type="number" inputMode="numeric" min={0} value={isi.jasa_jastiper} onChange={(e) => ubah("jasa_jastiper", e.target.value)} required className={input} /></div>
        <div><label htmlFor="ongkir-jastip" className="block text-sm font-bold">Ongkir</label><input id="ongkir-jastip" name="ongkir" type="number" inputMode="numeric" min={0} value={isi.ongkir} onChange={(e) => ubah("ongkir", e.target.value)} required className={input} /></div>
      </div>
      <p className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-3 text-sm">Estimasi dana: <strong>Rp {estimasi.toLocaleString("id-ID")}</strong> · termasuk Biaya Layanan Rp4.000, belum termasuk PPN bila berlaku dan biaya DOKU saat bayar.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={simpanDraft} className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-2 px-4 py-2 text-sm font-bold">Simpan draft di browser</button>
        <button type="submit" disabled={sibuk} className="rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-2 text-sm font-bold text-kongsi-parchment shadow-hard disabled:opacity-50">{sibuk ? "Mengirim…" : minta ? "Bagikan permintaan" : requestId ? "Jawab permintaan" : "Terbitkan penawaran"}</button>
      </div>
      {pesan && <p role={berhasil ? "status" : "alert"} className={`rounded border-2 border-kongsi-ink p-3 text-sm ${berhasil ? "bg-kongsi-sage" : "bg-kongsi-beeswax"}`}>{pesan}{!berhasil && pesan.toLowerCase().includes("masuk") && <Link href="/masuk" className="ml-2 font-bold underline">Masuk atau daftar</Link>}</p>}
    </form>
  );
}
