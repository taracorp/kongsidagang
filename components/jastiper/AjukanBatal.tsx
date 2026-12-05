"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ajukanBatalPemesanAction } from "@/app/actions/jastiper";

export function AjukanBatal({ orderId }: { orderId: string }) {
  const router = useRouter();
  const idem = useRef("");
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<string | null>(null);

  async function ajukan() {
    if (sibuk) return;
    setSibuk(true);
    setPesan(null);
    if (!idem.current) idem.current = crypto.randomUUID();
    const form = new FormData();
    form.set("order_id", orderId);
    form.set("idem", idem.current);
    try {
      const hasil = await ajukanBatalPemesanAction(form);
      if (hasil.error) setPesan(hasil.error);
      else {
        setPesan(hasil.data === "diajukan"
          ? "Permintaan diterima. Dana belum dikembalikan; menunggu verifikasi penyedia pembayaran."
          : "Pesanan dibatalkan.");
        router.refresh();
      }
    } catch {
      setPesan("Permintaan belum berhasil. Silakan coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  return <div className="space-y-2">
    <button type="button" onClick={ajukan} disabled={sibuk}
      className="rounded border-2 border-kongsi-ink bg-kongsi-parchment px-4 py-2 text-sm font-bold text-kongsi-ink shadow-hard disabled:opacity-50">
      {sibuk ? "Mengajukan…" : "Ajukan pembatalan"}
    </button>
    {pesan && <p role="status" className="text-sm text-kongsi-ink">{pesan}</p>}
  </div>;
}
