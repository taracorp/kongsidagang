"use client";

import { useState } from "react";

type HasilCheckout = {
  invoice?: string;
  amount?: number;
  url?: string;
  error?: string;
  penanda?: string;
};

export function JastiperBayarForm() {
  const [orderId, setOrderId] = useState("JT-UJI-001");
  const [jenis, setJenis] = useState<"pokok" | "tambahan">("pokok");
  const [idempotencyKey, setIdempotencyKey] = useState(() => `uji-${Math.random().toString(36).slice(2, 10)}`);
  const [hasil, setHasil] = useState<HasilCheckout | null>(null);
  const [loading, setLoading] = useState(false);

  async function kirim(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setHasil(null);
    try {
      const res = await fetch("/api/jastiper/payment/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, jenis, idempotencyKey }),
      });
      setHasil((await res.json()) as HasilCheckout);
    } catch {
      setHasil({ error: "Permintaan tagihan gagal." });
    } finally {
      setLoading(false);
    }
  }

  const input = "w-full rounded-[4px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[14px]";
  const label = "mb-1 block text-[12px] font-semibold text-kongsi-ink-soft";

  return (
    <div>
      <form onSubmit={kirim} className="space-y-4">
        <div>
          <label className={label} htmlFor="orderId">ID pesanan</label>
          <input id="orderId" className={input} value={orderId} onChange={(e) => setOrderId(e.target.value)} required />
        </div>
        <div>
          <label className={label} htmlFor="jenis">Jenis tagihan</label>
          <select
            id="jenis"
            className={input}
            value={jenis}
            onChange={(e) => setJenis(e.target.value as "pokok" | "tambahan")}
          >
            <option value="pokok">Dana Jastip pokok</option>
            <option value="tambahan">Pembayaran tambahan (setelah setuju harga)</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="idem">Kunci idempotensi (dobel klik pakai kunci sama)</label>
          <input id="idem" className={input} value={idempotencyKey} onChange={(e) => setIdempotencyKey(e.target.value)} required />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-[5px] border-2 border-kongsi-ink bg-kongsi-grenadine px-5 py-2 font-semibold text-kongsi-parchment shadow-hard disabled:opacity-50"
        >
          {loading ? "Membuat tagihan…" : "Buat tagihan"}
        </button>
      </form>

      {hasil && (
        <div className="mt-5 rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment-3 p-4 text-[13px] shadow-hard-sm">
          {hasil.error ? (
            <p className="font-semibold text-kongsi-bad">{hasil.error}</p>
          ) : (
            <>
              <p>Tagihan: <span className="font-mono">{hasil.invoice}</span></p>
              <p className="mt-1">Total Dana Jastip: <strong>Rp {hasil.amount?.toLocaleString("id-ID")}</strong></p>
              <a className="mt-3 inline-block underline" href={hasil.url}>Buka halaman bayar uji →</a>
              <p className="mt-3 text-[11px] text-kongsi-ink-soft">{hasil.penanda}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
