import {
  PENANDA_SANDBOX,
  pastikanSandboxJastip,
  prosesWebhookUji,
  type StatusTagihanJastip,
} from "@/lib/payment/jastiper-sandbox";
import { prosesGagalTagihan, prosesLunasTagihan } from "@/lib/domain/jastiper-pembayaran";

export const dynamic = "force-dynamic";

/** Webhook uji (tiruan notifikasi DOKU). external_id unik → replay diabaikan. */
export async function POST(req: Request) {
  try {
    pastikanSandboxJastip();
  } catch {
    return Response.json({ error: "Gate produksi Jastip belum dibuka." }, { status: 503 });
  }
  let b: {
    externalId?: string;
    invoice?: string;
    status?: string;
    amount?: number;
    channel?: string | null;
    token?: string;
  };
  try {
    b = await req.json();
  } catch {
    return Response.json({ error: "Body tidak valid." }, { status: 400 });
  }
  if (!b.externalId || !b.invoice || !b.status) {
    return Response.json({ error: "externalId, invoice, status wajib diisi." }, { status: 400 });
  }
  const status = b.status.toUpperCase() as StatusTagihanJastip;
  const token = req.headers.get("x-jastip-uji-token") ?? b.token ?? null;
  const hasil = await prosesWebhookUji(
    {
      externalId: b.externalId,
      invoice: b.invoice,
      status,
      amount: Number(b.amount),
      channel: b.channel ?? null,
      token,
    },
    async (tagihan, st, channel) => {
      if (st === "SUCCESS") return prosesLunasTagihan(tagihan.invoice, tagihan.amount, channel);
      if (st === "FAILED" || st === "EXPIRED") {
        await prosesGagalTagihan(tagihan.invoice, st);
        return "sudah";
      }
      return "sudah";
    },
  );
  if (hasil === "ditolak") {
    return Response.json({ responseCode: "2000001", responseMessage: "Webhook uji ditolak", penanda: PENANDA_SANDBOX }, { status: 401 });
  }
  return Response.json({
    responseCode: "2000000",
    responseMessage: hasil === "duplikat" ? "Duplikat diabaikan" : "Successful",
    hasil,
    penanda: PENANDA_SANDBOX,
  });
}
