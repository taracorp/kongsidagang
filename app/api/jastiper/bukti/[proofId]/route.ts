import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getStaffSession, isAdminUp } from "@/lib/roles";
import { aksesBukti } from "@/lib/domain/jastiper/bukti";
import { bacaBuktiPrivat } from "@/lib/storage/jastip-privat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Akses Bukti Beli bersifat privat & diaudit. Bukan URL CDN publik (AC-14).
// Hanya pemesan, Jastiper pemilik, atau Admin Sengketa. Berkas dibaca dari storage privat
// (di luar /uploads) dan dikirim dengan Cache-Control: private, no-store.

export async function GET(_req: Request, ctx: { params: Promise<{ proofId: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Silakan masuk dulu." }, { status: 401 });
  const staff = await getStaffSession();
  const { proofId } = await ctx.params;
  const p = await aksesBukti(proofId, user.id, isAdminUp(staff.role) ? "admin" : "biasa");
  if (!p) return NextResponse.json({ error: "Bukti tidak tersedia." }, { status: 404 });

  const berkas = await bacaBuktiPrivat(p.storage_key);
  if (!berkas) return NextResponse.json({ error: "Berkas bukti tidak ditemukan." }, { status: 404 });

  return new NextResponse(new Uint8Array(berkas.buffer), {
    status: 200,
    headers: {
      "Content-Type": berkas.mime,
      "Content-Length": String(berkas.buffer.length),
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'inline; filename="bukti-jastip.jpg"',
      "X-Content-Type-Options": "nosniff",
    },
  });
}
