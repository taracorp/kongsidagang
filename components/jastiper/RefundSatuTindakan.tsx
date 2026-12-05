"use client";

import { useState } from "react";
import { KongsiButton } from "@/components/kongsi/KongsiButton";

const LANGKAH = [
  "Status → Batal · Dana Jastip kembali",
  "Ledger Dana Jastip → dikembalikan",
  "Kuota & hold dilepas",
  "Kabar dikirim ke pemesan",
];

/**
 * PRD §5.3 — satu tindakan atomik. Tidak ada alur "refund menyusul".
 * Sandbox: kelima hal di atas ditampilkan sebagai satu hasil, bukan several langkah klik.
 */
export function RefundSatuTindakan({ orderId }: { orderId: string }) {
  const [alasan, setAlasan] = useState("");
  const [hasil, setHasil] = useState(false);

  return (
    <section className="rounded-[6px] border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard">
      <h3 className="mb-1 font-fraunces text-lg font-black text-kongsi-indigo">Stok habis / refund</h3>
      <p className="mb-3 text-[12px] leading-snug text-kongsi-ink-soft">
        Satu tindakan membatalkan pesanan dan mengembalikan Dana Jastip. Gagal di tengah → rollback seluruhnya.
      </p>

      <label className="mb-2 block text-[12px] font-bold" htmlFor={`alasan-refund-${orderId}`}>
        Alasan (wajib)
      </label>
      <textarea
        id={`alasan-refund-${orderId}`}
        value={alasan}
        onChange={(e) => {
          setAlasan(e.target.value);
          setHasil(false);
        }}
        rows={2}
        placeholder="Contoh: barang habis di lokasi event"
        className="mb-3 w-full rounded-[3px] border-2 border-kongsi-ink bg-kongsi-parchment-3 px-3 py-2 text-[13px] focus:outline-2 focus:outline-kongsi-grenadine"
      />

      <KongsiButton block disabled={alasan.trim() === ""} onClick={() => setHasil(true)}>
        Tandai stok habis & refund
      </KongsiButton>

      {hasil ? (
        <div role="status" className="mt-3 rounded-[4px] border-2 border-kongsi-ink bg-kongsi-sage p-3">
          <div className="mb-2 text-[13px] font-black text-kongsi-ink">Selesai dalam satu transaksi (sandbox)</div>
          <ul className="space-y-1 text-[12px]">
            {LANGKAH.map((l) => (
              <li key={l}>✓ {l}</li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-kongsi-ink-soft">Aksi idempoten — klik ulang tidak menggandakan refund.</p>
        </div>
      ) : null}
    </section>
  );
}
