"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ambilSlotAction } from "@/app/actions/jastiper";

export function AmbilSlot({ offerId }: { offerId: string }) {
  const router = useRouter();
  const idem = useRef<string>("");
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  async function ambil() {
    if (sibuk) return;
    setSibuk(true);
    setGalat(null);
    const form = new FormData();
    form.set("offer_id", offerId);
    if (!idem.current) idem.current = crypto.randomUUID();
    form.set("idem", idem.current);
    try {
      const hasil = await ambilSlotAction(form);
      if (hasil.error) {
        setGalat(hasil.error);
        return;
      }
      if (hasil.data?.order_id) router.push(`/jastiper/${hasil.data.order_id}`);
    } catch {
      setGalat("Slot belum dapat diambil. Silakan coba lagi.");
    } finally {
      setSibuk(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={ambil} disabled={sibuk} className="rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-5 py-3 text-sm font-bold text-kongsi-parchment shadow-hard disabled:opacity-50">
        {sibuk ? "Mengambil slot…" : "Ambil slot"}
      </button>
      {galat && <p role="alert" className="mt-2 text-sm text-kongsi-bad">{galat}</p>}
      {galat?.toLowerCase().includes("masuk") && <Link href="/masuk" className="mt-2 inline-block text-sm font-bold text-kongsi-grenadine underline">Masuk atau daftar untuk ambil slot</Link>}
    </div>
  );
}
