import { NextResponse } from "next/server";
import { modeSandbox, validIdem, TUJUAN_BAYAR } from "@/lib/domain/jastiper/aturan";
import { catatEventBayar } from "@/lib/domain/jastiper/pembayaran";

export const runtime = "nodejs";

// Webhook pembayaran Dana Jastip (sandbox). external_id unik → replay diabaikan (AC-20).
// Token dari env — JANGAN hardcode. Gate produksi (G1) belum dibuka.

export async function POST(req: Request) {
  if (!modeSandbox()) {
    return NextResponse.json({ error: "Webhook pembayaran Jastip produksi belum tersedia (G1)." }, { status: 503 });
  }
  const token = process.env.JASTIPER_WEBHOOK_TOKEN;
  if (!token || req.headers.get("x-jastiper-token") !== token) {
    return NextResponse.json({ error: "Tidak berwenang." }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON tidak valid." }, { status: 400 });
  }
  try {
    const hasil = await catatEventBayar({
      external_id: validIdem(body.external_id),
      order_id: validIdem(body.order_id),
      idem: validIdem(body.idem),
      amount: Number(body.amount),
      tujuan: body.tujuan === TUJUAN_BAYAR.tambahan ? TUJUAN_BAYAR.tambahan : TUJUAN_BAYAR.dana,
      payload: body as Record<string, unknown>,
    });
    return NextResponse.json({ hasil });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal memproses webhook." }, { status: 400 });
  }
}
