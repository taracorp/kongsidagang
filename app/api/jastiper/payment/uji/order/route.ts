import { PENANDA_SANDBOX, pastikanSandboxJastip } from "@/lib/payment/jastiper-sandbox";
import { buatOrderJastip, lihatOrderJastip } from "@/lib/domain/jastiper-pembayaran";

export const dynamic = "force-dynamic";

/** Hanya untuk uji: menyiapkan order sandbox. Tidak boleh dipakai di produksi. */
export async function POST(req: Request) {
  try {
    pastikanSandboxJastip();
  } catch {
    return Response.json({ error: "Gate produksi Jastip belum dibuka." }, { status: 503 });
  }
  let b: { orderId?: string; pemesanId?: string; jastiperId?: string; totalDana?: number };
  try {
    b = await req.json();
  } catch {
    return Response.json({ error: "Body tidak valid." }, { status: 400 });
  }
  try {
    if (!b.orderId || !b.pemesanId || !b.jastiperId) throw new Error("orderId, pemesanId, jastiperId wajib diisi.");
    const o = buatOrderJastip({
      orderId: b.orderId,
      pemesanId: b.pemesanId,
      jastiperId: b.jastiperId,
      totalDana: Number(b.totalDana),
    });
    return Response.json({ order: o, penanda: PENANDA_SANDBOX }, { status: 201 });
  } catch (e) {
    return Response.json({ error: (e as Error).message, penanda: PENANDA_SANDBOX }, { status: 400 });
  }
}

export async function GET(req: Request) {
  try {
    pastikanSandboxJastip();
  } catch {
    return Response.json({ error: "Gate produksi Jastip belum dibuka." }, { status: 503 });
  }
  const orderId = new URL(req.url).searchParams.get("orderId") ?? "";
  const o = lihatOrderJastip(orderId);
  if (!o) return Response.json({ error: "Order sandbox tidak ditemukan." }, { status: 404 });
  return Response.json({ order: o, penanda: PENANDA_SANDBOX });
}
