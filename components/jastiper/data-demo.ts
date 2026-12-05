import { CONTOH_PENAWARAN } from "./konstanta";
import type { PenawaranJastip, RiwayatItem } from "./types";

export function cariPenawaran(id: string): PenawaranJastip | undefined {
  return CONTOH_PENAWARAN.find((p) => p.id === id);
}

export const RIWAYAT_DEMO: RiwayatItem[] = [
  { label: "Penawaran dibuat", waktu: "25 Nov 2026 · 09.12", tone: "selesai" },
  { label: "Slot diambil pemesan", waktu: "26 Nov 2026 · 14.03", tone: "selesai" },
  {
    label: "Dana Jastip ditahan",
    waktu: "26 Nov 2026 · 14.05",
    keterangan: "Pembayaran sandbox, bukan uang nyata.",
    tone: "aktif",
  },
  { label: "Menunggu Jastiper mulai membeli", waktu: "—", tone: "netral" },
];
