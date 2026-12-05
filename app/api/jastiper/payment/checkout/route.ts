import { getSessionUser } from "@/lib/auth";
import { buatTagihanJastip } from "@/lib/domain/jastiper/tagihan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Buat tagihan Dana Jastip BERBASIS DB untuk satu pesanan.
 * - Nominal dihitung server dari snapshot penawaran (klien tidak mengirim nominal).
 * - Wajib login sebagai pemesan pesanan itu.
 * - Pembayaran nyata tetap diblokir sampai gate G5 ditandatangani Tara.
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Silakan masuk dulu." }, { status: 401 });

  let b: { orderId?: string; jenis?: string; metode?: string };
  try {
    b = await req.json();
  } catch {
    return Response.json({ error: "Body tidak valid." }, { status: 400 });
  }
  if (!b.orderId) return Response.json({ error: "orderId wajib diisi." }, { status: 400 });

  try {
    const t = await buatTagihanJastip({
      orderId: b.orderId,
      jenis: b.jenis === "tambahan" ? "tambahan" : "pokok",
      pemesanUserId: user.id,
      metode: b.metode,
    });
    return Response.json({
      intentId: t.intentId,
      invoice: t.invoice,
      jenis: t.jenis,
      neto: t.neto,
      biayaDoku: t.biayaDoku,
      bruto: t.bruto,
      amount: t.amount,
      metode: t.metode,
      status: t.status,
      url: t.url,
      expiresAt: t.expiresAt.toISOString(),
      driver: t.driver,
    });
  } catch (e) {
    const pesan = e instanceof Error ? e.message : "Tagihan gagal dibuat.";
    const gate = /gate produksi|belum ditandatangani/i.test(pesan);
    return Response.json({ error: pesan }, { status: gate ? 409 : 400 });
  }
}
