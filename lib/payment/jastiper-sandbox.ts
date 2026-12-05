import "server-only";
import { mockDiizinkan } from "@/lib/mode-uji";

// ============================================================
// JASTIP SANDBOX — pembayaran tiruan untuk Fase 1 (PRD §11).
//
// ATURAN KERAS (arahan Tara, PRD §1/§8, KEPUTUSAN-BISNIS.md):
// - TIDAK ada kunci DOKU asli, tidak ada uang nyata, tidak ada akun produksi.
//   Provider ini sepenuhnya in-memory dan tidak pernah memanggil jaringan.
// - Semua angka biaya/provider masih blocker (D1–D5, G1) → memakai nilai nol
//   bertanda `SANDBOX/BUTUH VALIDASI`. Jangan dipakai untuk tagihan produksi.
// - Tidak menulis secret/env mentah ke log; token uji di bawah BUKAN rahasia.
// - Tidak menyentuh `balance` / `wallet` / `topup` (Saldo Barter).
// ============================================================

export const PENANDA_SANDBOX = "SANDBOX/BUTUH VALIDASI";

/** Nilai placeholder. Semua masih menunggu tanda tangan Tara di KEPUTUSAN-BISNIS.md. */
export const KONSTANTA_JASTIP_SANDBOX = {
  provider: "JASTIP-SANDBOX",
  biayaLayanan: 0, // D1
  marginJastiperMaks: 0, // D2
  mdr: 0, // D3
  biayaFlat: 0, // D3
  ppn: 0, // D4
  biayaTransfer: 0, // D5
  tenggatBayarMenit: 30, // E1
  kurir: "RESI-MANUAL-UJI", // G2
} as const;

export const CATATAN_KONSTANTA: Record<keyof typeof KONSTANTA_JASTIP_SANDBOX, string> = {
  provider: `${PENANDA_SANDBOX} — G1 (provider pembayaran)`,
  biayaLayanan: `${PENANDA_SANDBOX} — D1 (Biaya Layanan platform)`,
  marginJastiperMaks: `${PENANDA_SANDBOX} — D2 (jasa Jastiper)`,
  mdr: `${PENANDA_SANDBOX} — D3 (biaya pembayaran)`,
  biayaFlat: `${PENANDA_SANDBOX} — D3 (biaya pembayaran)`,
  ppn: `${PENANDA_SANDBOX} — D4 (PPN)`,
  biayaTransfer: `${PENANDA_SANDBOX} — D5 (pencairan)`,
  tenggatBayarMenit: `${PENANDA_SANDBOX} — E1 (tenggat bayar)`,
  kurir: `${PENANDA_SANDBOX} — G2 (provider kurir)`,
};

/** Token publik untuk webhook uji. Bukan secret, tidak dibaca dari env produksi. */
export const TOKEN_WEBHOOK_UJI = "JASTIP-UJI-TOKEN";

export type StatusTagihanJastip = "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";
export type JenisTagihanJastip = "pokok" | "tambahan";

export type TagihanSandbox = {
  invoice: string;
  orderId: string;
  jenis: JenisTagihanJastip;
  amount: number;
  status: StatusTagihanJastip;
  idempotencyKey: string;
  dibuatAt: number;
  kedaluwarsaAt: number;
  channel: string | null;
};

const gudangTagihan = new Map<string, TagihanSandbox>();
const eventWebhook = new Set<string>();

/** Hanya untuk uji/reset antar skenario. Jangan dipakai di alur produksi. */
export function resetTagihanSandbox(): void {
  gudangTagihan.clear();
  eventWebhook.clear();
}

export function daftarTagihanSandbox(): TagihanSandbox[] {
  return [...gudangTagihan.values()];
}

export function invoiceJastip(orderId: string, jenis: JenisTagihanJastip, idempotencyKey: string): string {
  const kunci = idempotencyKey.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "kunci";
  return `JT-${orderId}-${jenis.toUpperCase()}-${kunci}`;
}

export function urlBayarUji(invoice: string): string {
  return `/jastiper/bayar/uji?invoice=${encodeURIComponent(invoice)}`;
}

export type InputTagihanSandbox = {
  orderId: string;
  jenis: JenisTagihanJastip;
  amount: number;
  idempotencyKey: string;
  now?: number;
};

/**
 * Buat tagihan sandbox. Idempoten menurut `idempotencyKey` + `orderId` + `jenis`:
 * dobel klik memakai kunci yang sama menghasilkan invoice yang SAMA, bukan tagihan ganda.
 */
export function buatTagihanSandbox(i: InputTagihanSandbox): TagihanSandbox {
  if (!Number.isInteger(i.amount) || i.amount <= 0) throw new Error("Nominal Dana Jastip harus bulat dan > 0.");
  if (!i.idempotencyKey) throw new Error("idempotency_key wajib diisi.");
  const invoice = invoiceJastip(i.orderId, i.jenis, i.idempotencyKey);
  const ada = gudangTagihan.get(invoice);
  if (ada) {
    if (ada.amount !== i.amount) throw new Error("idempotency_key dipakai ulang untuk nominal lain.");
    return ada;
  }
  const now = i.now ?? Date.now();
  const t: TagihanSandbox = {
    invoice,
    orderId: i.orderId,
    jenis: i.jenis,
    amount: i.amount,
    status: "PENDING",
    idempotencyKey: i.idempotencyKey,
    dibuatAt: now,
    kedaluwarsaAt: now + KONSTANTA_JASTIP_SANDBOX.tenggatBayarMenit * 60_000,
    channel: null,
  };
  gudangTagihan.set(invoice, t);
  return t;
}

export function cekTagihanSandbox(invoice: string): TagihanSandbox | null {
  return gudangTagihan.get(invoice) ?? null;
}

/** Token uji: penanda publik, BUKAN kredensial. Tidak dicatat ke log. */
export function verifikasiWebhookUji(token: string | null | undefined): boolean {
  return token === TOKEN_WEBHOOK_UJI;
}

export type InputWebhookUji = {
  externalId: string;
  invoice: string;
  status: StatusTagihanJastip;
  amount: number;
  channel?: string | null;
  token?: string | null;
};

export type HasilWebhookUji = "diproses" | "duplikat" | "ditolak";

export type TerapanWebhookUji = (
  tagihan: TagihanSandbox,
  status: StatusTagihanJastip,
  channel: string | null,
) => Promise<"lunas" | "sudah" | "tolak">;

/**
 * Webhook uji yang meniru notifikasi DOKU. `external_id` unik → replay diabaikan.
 * Event ditandai SEBELUM `await` supaya dua notifikasi bersamaan tidak memproses dua kali.
 */
export async function prosesWebhookUji(input: InputWebhookUji, terapkan: TerapanWebhookUji): Promise<HasilWebhookUji> {
  if (!input.externalId) return "ditolak";
  if (!verifikasiWebhookUji(input.token)) return "ditolak";
  const t = gudangTagihan.get(input.invoice);
  if (!t) return "ditolak";
  if (!["PENDING", "SUCCESS", "FAILED", "EXPIRED"].includes(input.status)) return "ditolak";
  if (eventWebhook.has(input.externalId)) return "duplikat";
  if (input.status === "SUCCESS" && input.amount !== t.amount) return "ditolak";

  eventWebhook.add(input.externalId);
  try {
    t.status = input.status;
    t.channel = input.channel ?? null;
    await terapkan(t, input.status, t.channel);
    return "diproses";
  } catch (e) {
    eventWebhook.delete(input.externalId);
    throw e;
  }
}

/** Gate: modul ini HANYA boleh dipakai saat mode uji diizinkan (lihat lib/mode-uji.ts). */
export function sandboxJastipAktif(): boolean {
  // Jalur tiruan Jastiper tidak pernah boleh hidup pada layanan publik uang
  // nyata, sekalipun IZINKAN_MOCK diaktifkan untuk fitur uji lain.
  return process.env.NODE_ENV !== "production" && mockDiizinkan();
}

export function pastikanSandboxJastip(): void {
  if (!sandboxJastipAktif()) {
    throw new Error("Gate produksi Jastip belum dibuka. Pembayaran sandbox hanya berjalan di mode uji.");
  }
}
