import { createHash, timingSafeEqual } from "node:crypto";
import { prosesWebhook, type WebhookData } from "@/lib/domain/tukar-kirim";
import { tokenWebhookSet } from "@/lib/shipping/kiriminaja";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";

export const dynamic = "force-dynamic";

/** Cocokkan header Authorization dengan salah satu token yang diterima (timing-safe). */
function authDiterima(header: string | null, tokens: string[]): boolean {
  const a = Buffer.from(header ?? "");
  return tokens.some((t) => {
    const b = Buffer.from(`Bearer ${t}`);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/**
 * Callback status paket KiriminAja (daftarkan URL ini lewat POST /api/mitra/set_callback).
 * KiriminAja mengirim header Authorization: Bearer {api_key}. Token yang diterima diatur lewat
 * KIRIMINAJA_API_KEY + KIRIMINAJA_WEBHOOK_TOKENS (untuk UAT sandbox, lihat tokenWebhookSet()).
 */
export async function POST(req: Request) {
  const tokens = tokenWebhookSet();
  if (tokens.length === 0 || !authDiterima(req.headers.get("authorization"), tokens)) {
    // Diagnosa aman: catat SKEMA + sidik jari (sha256 8 hex) header — TANPA menyimpan token asli —
    // supaya bila format header KiriminAja berbeda dari dugaan, bisa terlihat tanpa membocorkan rahasia.
    const h = req.headers.get("authorization") ?? "";
    const skema = h.split(" ")[0] || "(kosong)";
    const sidik = h ? createHash("sha256").update(h).digest("hex").slice(0, 8) : "-";
    console.warn(`[kiriminaja] webhook 401 · skema=${skema} · sidik=${sidik} · tokenDikonfigurasi=${tokens.length}`);
    return new Response("Unauthorized", { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { method?: string; data?: WebhookData[] } | null;
  // 400 = minta kurir mengulang. Menerima body rusak dengan 200 membuat update status paket hilang selamanya.
  if (!body || typeof body.method !== "string" || !body.method || !Array.isArray(body.data)) {
    return Response.json({ ok: false, diproses: 0, galat: "Format callback tidak dikenal" }, { status: 400 });
  }
  let diproses: number;
  try {
    diproses = await prosesWebhook(body.method, body.data);
  } catch (e) {
    // 503 = retryable. Catat hanya nama kelas galat — jangan taruh payload/secret di log.
    console.error("[kiriminaja] webhook gagal diproses", body.method.slice(0, 60), e instanceof Error ? e.name : "galat");
    return Response.json({ ok: false, diproses: 0, galat: "Gagal memproses callback" }, { status: 503 });
  }
  // Log callback (sudah terverifikasi token) untuk diagnosa & bukti UAT; disimpan 500 terakhir.
  await prisma.kurirWebhookLog
    .create({ data: { method: body.method.slice(0, 60), payload: body as unknown as Prisma.InputJsonValue, diproses } })
    .catch(() => null);
  return Response.json({ ok: true, diproses });
}
