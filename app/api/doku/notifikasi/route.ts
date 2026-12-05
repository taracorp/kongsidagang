import { gagalkanIsiPundi } from "@/lib/domain/pundi";
import { gagalkanBelanja } from "@/lib/domain/belanja";
import { prosesLunas } from "@/lib/domain/pembayaran";
import { prosesNotifikasiJastip, uraiInvoice } from "@/lib/domain/jastiper/tagihan";
import { dokuConfig, verifikasiNotifikasi, PATH_NOTIFIKASI } from "@/lib/payment/doku";

export const dynamic = "force-dynamic";

/** Notifikasi pembayaran DOKU Checkout. Tanda tangan diverifikasi atas body mentah. */
export async function POST(req: Request) {
  const cfg = dokuConfig();
  if (!cfg) return new Response("DOKU belum dikonfigurasi", { status: 503 });
  const raw = await req.text();
  const ok = verifikasiNotifikasi(
    cfg,
    {
      clientId: req.headers.get("client-id"),
      requestId: req.headers.get("request-id"),
      timestamp: req.headers.get("request-timestamp"),
      signature: req.headers.get("signature"),
    },
    raw,
    PATH_NOTIFIKASI,
  );
  if (!ok) return new Response("Invalid signature", { status: 401 });

  let body: {
    order?: { invoice_number?: string; amount?: number };
    transaction?: { status?: string; original_request_id?: string };
    channel?: { id?: string };
  };
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const invoice = body.order?.invoice_number;
  const status = String(body.transaction?.status ?? "").toUpperCase();
  if (!invoice) return new Response("Bad request", { status: 400 });

  // Jastiper: invoice JT-… (Dana Jastip pokok) atau JT-…-T (tambahan). Nominal & idempotensi
  // divalidasi di domain; replay external_id yang sama diabaikan.
  if (uraiInvoice(invoice)) {
    const hasil = await prosesNotifikasiJastip({
      invoice,
      amount: Number(body.order?.amount),
      status,
      externalId: req.headers.get("request-id") ?? `${invoice}:${status}:${body.order?.amount ?? ""}`,
      originalRequestId: body.transaction?.original_request_id ?? null,
      channel: body.channel?.id ?? null,
      payload: body as unknown as Record<string, unknown>,
    });
    return Response.json({ responseCode: "2000000", responseMessage: "Successful", hasil });
  }

  // Lunas: belanja (KD-BLJ-…) → Voucher terbit; Saldo → dikredit + Bayar Langsung dijalankan.
  // Nominal tidak cocok dicatat sebagai pembayaran bermasalah (tidak diproses otomatis).
  if (status === "SUCCESS") await prosesLunas(invoice, Number(body.order?.amount), body.channel?.id ?? null);
  else if (status === "FAILED" || status === "EXPIRED") {
    if (invoice.startsWith("KD-BLJ-")) await gagalkanBelanja(invoice, status === "FAILED" ? "gagal" : "kedaluwarsa");
    else await gagalkanIsiPundi(invoice, status === "FAILED" ? "failed" : "expired");
  }
  return Response.json({ responseCode: "2000000", responseMessage: "Successful" });
}
