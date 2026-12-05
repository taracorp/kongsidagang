import { getStaffSession } from "@/lib/roles";
import { jdb } from "@/lib/domain/jastiper/db";
import { bolehLihatStatusTagihan } from "@/lib/domain/jastiper/akses";
import { tagihanJastip } from "@/lib/domain/jastiper/pembayaran";
import { uraiInvoice } from "@/lib/domain/jastiper/tagihan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Ringkasan tagihan DB per pesanan.
 * Hanya pemesan, Jastiper pesanan itu, atau admin/ketua. Pewarta (redaksi Kabar) DITOLAK.
 */
export async function GET(req: Request) {
  const staff = await getStaffSession();
  if (!staff.userId) return Response.json({ error: "Silakan masuk dulu." }, { status: 401 });

  const invoice = new URL(req.url).searchParams.get("invoice") ?? "";
  const urai = uraiInvoice(invoice);
  if (!urai) return Response.json({ error: "Invoice bukan milik Jastiper." }, { status: 400 });

  const order = await jdb.jastipOrder.findUnique({ where: { invoice: urai.invoicePokok } });
  if (!order) return Response.json({ error: "Pesanan tidak ditemukan." }, { status: 404 });

  const profil = await jdb.jastiperProfile.findUnique({ where: { user_id: staff.userId } });
  const pihak = bolehLihatStatusTagihan({
    userId: staff.userId,
    orderPemesanId: order.pemesan_id,
    orderJastiperProfileId: order.jastiper_id,
    jastiperProfileId: profil?.id ?? null,
    staffRole: staff.role,
  });
  if (!pihak) return Response.json({ error: "Tidak berwenang." }, { status: 403 });

  const ringkas = await tagihanJastip(order.id);
  const events = await jdb.jastipPaymentEvent.findMany({
    where: { order_id: order.id },
    orderBy: { created_at: "desc" },
    take: 10,
    select: { external_id: true, amount: true, tujuan: true, status: true, created_at: true },
  });

  return Response.json({ jenis: urai.jenis, tagihan: ringkas, events });
}
