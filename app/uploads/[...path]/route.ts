import { readFile } from "node:fs/promises";
import path from "node:path";
import { UPLOAD_DIR, CONTENT_TYPE } from "@/lib/uploads";
import { jdb } from "@/lib/domain/jastiper/db";
import { getStaffSession, isAdminUp } from "@/lib/roles";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const parts = (await params).path;

  // Bukti privat Jastiper (dan bucket privat lain) TIDAK PERNAH boleh disajikan publik.
  // Hanya route terotorisasi /api/jastiper/bukti/[proofId] yang boleh membaca.
  //
  // Segmen dipecah ulang pada "/" dan "\" karena pemisah bisa diselundupkan sebagai %2F
  // (mis. /uploads/privat%2Fjastip%2Fx.jpg) sehingga parts[0] menjadi "privat/jastip/x.jpg".
  const segmen = parts
    .flatMap((p) => String(p).replace(/\\/g, "/").split("/"))
    .filter(Boolean);
  if (segmen.some((s) => s.toLowerCase() === "privat")) {
    return new Response("Not found", { status: 404 });
  }

  let pribadi = false;
  const fotoJastip = segmen[0] === "jastiper";
  if (fotoJastip) {
    if (segmen.length !== 3 || segmen[1] !== "penawaran" || !/^[a-f0-9-]{36}\.jpg$/.test(segmen[2])) {
      return new Response("Not found", { status: 404 });
    }
    const fotoUrl = `/uploads/${segmen.join("/")}`;
    const offers = await jdb.jastipOffer.findMany({ where: { foto_url: fotoUrl }, take: 10 });
    if (offers.length === 0) return new Response("Not found", { status: 404 });
    const bolehPublik = offers.some((o) => o.status === "terbit" ||
      (o.jenis === "request_jastip" && o.status === "draf" && Boolean(o.moderasi_at)));
    if (!bolehPublik) {
      const staff = await getStaffSession();
      if (!staff.userId || (!isAdminUp(staff.role) && !offers.some((o) => o.dibuat_oleh === staff.userId))) {
        return new Response("Not found", { status: 404 });
      }
      pribadi = true;
    }
  }

  const abs = path.resolve(UPLOAD_DIR, ...segmen);
  // Tolak path traversal (../) keluar dari UPLOAD_DIR.
  if (!abs.startsWith(UPLOAD_DIR + path.sep)) return new Response("Not found", { status: 404 });
  // Lapis kedua: apa pun yang (setelah resolusi) berada di dalam folder privat tetap ditolak.
  const akarPrivat = path.resolve(UPLOAD_DIR, "privat");
  if (abs === akarPrivat || abs.startsWith(akarPrivat + path.sep)) {
    return new Response("Not found", { status: 404 });
  }

  const type = CONTENT_TYPE[path.extname(abs).slice(1).toLowerCase()];
  if (!type) return new Response("Not found", { status: 404 });
  try {
    const buf = await readFile(abs);
    return new Response(buf, {
      headers: { "Content-Type": type, "Cache-Control": pribadi ? "private, no-store" : fotoJastip ? "public, max-age=60" : "public, max-age=31536000, immutable" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
