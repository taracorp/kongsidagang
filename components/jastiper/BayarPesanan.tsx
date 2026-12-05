"use client";

import { useState } from "react";

type Metode = { kode: string; label: string };
type Hasil = { url?: string; bruto?: number; neto?: number; biayaDoku?: number; error?: string };

export function BayarPesanan({ orderId, jenis, metode }: { orderId: string; jenis: "pokok" | "tambahan"; metode: Metode[] }) {
  const [pilihan, setPilihan] = useState(metode[0]?.kode ?? "");
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [tagihan, setTagihan] = useState<Hasil | null>(null);

  async function bayar() {
    if (sibuk || !pilihan) return;
    setSibuk(true);
    setGalat(null);
    try {
      const res = await fetch("/api/jastiper/payment/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, jenis, metode: pilihan }),
      });
      const hasil = (await res.json()) as Hasil;
      if (!res.ok || !hasil.url) {
        setGalat(hasil.error || "Tagihan belum dapat dibuat.");
        return;
      }
      setTagihan(hasil);
    } catch {
      setGalat("Koneksi pembayaran gagal. Silakan coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold text-kongsi-ink" htmlFor="metode-jastip">Metode pembayaran</label>
      <select id="metode-jastip" value={pilihan} disabled={!!tagihan} onChange={(e) => setPilihan(e.target.value)} className="w-full rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-2 text-sm">
        {metode.map((m) => <option key={m.kode} value={m.kode}>{m.label}</option>)}
      </select>
      {!tagihan && <button type="button" onClick={bayar} disabled={sibuk || !pilihan} className="rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-5 py-3 text-sm font-bold text-kongsi-parchment shadow-hard disabled:opacity-50">
        {sibuk ? "Menyiapkan tagihan…" : "Lihat tagihan"}
      </button>}
      {tagihan?.url && <div className="rounded border-2 border-kongsi-ink bg-kongsi-parchment-3 p-3 text-sm">
        <p>Dana Jastip: Rp {tagihan.neto?.toLocaleString("id-ID")}</p>
        <p>Biaya DOKU: Rp {tagihan.biayaDoku?.toLocaleString("id-ID")}</p>
        <p className="mt-1 font-bold">Total bayar: Rp {tagihan.bruto?.toLocaleString("id-ID")}</p>
        <a href={tagihan.url} className="mt-3 inline-block rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-2 font-bold text-kongsi-parchment">Bayar sekarang</a>
      </div>}
      {galat && <p role="alert" className="text-sm text-kongsi-bad">{galat}</p>}
    </div>
  );
}
