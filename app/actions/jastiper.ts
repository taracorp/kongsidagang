"use server";

import { revalidatePath } from "next/cache";
import { jdb } from "@/lib/domain/jastiper/db";
import { getStaffSession, isAdminUp } from "@/lib/roles";
import { TUJUAN_BAYAR, modeSandbox, validIdem } from "@/lib/domain/jastiper/aturan";
import * as J from "@/lib/domain/jastiper/indeks";
import { simpanBuktiDariBerkas, simpanResiDariBerkas, simpanSengketaDariBerkas } from "@/lib/domain/jastiper/bukti-berkas";
import { hapusFotoPenawaran, simpanFotoPenawaran } from "@/lib/storage/jastip-listing";
import { rekonsiliasiIntentMenyiapkan } from "@/lib/domain/jastiper/tagihan";
import { setujuiProfilOlehAdmin } from "@/lib/domain/jastiper/profil";
import { angkaFormJastip } from "@/lib/domain/jastiper/input-angka";
import { run, requireUser, requireAdminUp } from "./_util";

// Semua tulis data Jastiper lewat Server Actions. Guest hanya bisa menyimpan draft (AC-02).
// Semua nominal dihitung server; klien tidak bisa menentukan total Dana Jastip.

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const tanggal = (f: FormData, k: string) => {
  const d = new Date(s(f, k));
  if (Number.isNaN(d.getTime())) throw new Error(`Tanggal ${k} tidak valid.`);
  return d;
};
const biayaDariForm = (f: FormData) => ({
  harga_barang: angkaFormJastip(f.get("harga_barang"), "Harga barang"),
  jasa_jastiper: angkaFormJastip(f.get("jasa_jastiper"), "Jasa Jastiper", true),
  ongkir: angkaFormJastip(f.get("ongkir"), "Ongkir", true),
});
const penawaranDariForm = (f: FormData, fotoUrl = s(f, "foto_url")) => ({
  judul: s(f, "judul"),
  kategori: s(f, "kategori") || null,
  lokasi: s(f, "lokasi") || null,
  deskripsi: s(f, "deskripsi") || null,
  foto_url: fotoUrl,
  foto_kota: s(f, "foto_kota") || null,
  foto_provinsi: s(f, "foto_provinsi") || null,
  biaya: biayaDariForm(f),
  kuota: angkaFormJastip(f.get("kuota"), "Kuota"),
  tenggat_slot: tanggal(f, "tenggat_slot"),
  tenggat_event: tanggal(f, "tenggat_event"),
});

/** Daftar sebagai Jastiper (calon; butuh persetujuan pengurus). Idempoten per user. */
export async function daftarJastiper() {
  return run(async () => {
    const user = await requireUser();
    const ada = await jdb.jastiperProfile.findUnique({ where: { user_id: user.id } });
    if (ada) return { id: ada.id, status: ada.status };
    const p = await jdb.jastiperProfile.create({ data: { user_id: user.id, status: "calon" } });
    return { id: p.id, status: p.status };
  });
}

export async function setujuiProfilJastiper(profileId: string) {
  return run(async () => {
    const staff = await requireAdminUp();
    await setujuiProfilOlehAdmin(profileId, staff.userId!);
    revalidatePath("/admin/jastiper");
  });
}

export async function rekonsiliasiIntentJastipAction(intentId: string) {
  return run(async () => {
    await requireAdminUp();
    const status = await rekonsiliasiIntentMenyiapkan(intentId);
    revalidatePath("/admin/jastiper");
    return { status };
  });
}

export async function putusModerasiJastipAction(form: FormData) {
  return run(async () => {
    await requireAdminUp();
    const staff = await getStaffSession();
    const keputusan = s(form, "keputusan") === "setuju" ? "setuju" : "tolak";
    const hasil = await J.putusModerasiPenawaran(s(form, "offer_id"), staff.userId ?? "", keputusan, s(form, "alasan"));
    revalidatePath("/admin/jastiper");
    revalidatePath("/jastiper");
    revalidatePath("/jastiper/permintaan");
    return hasil;
  });
}

export async function buatOpenJastipAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const profil = await jdb.jastiperProfile.findUnique({ where: { user_id: user.id } });
    if (profil?.status !== "aktif") throw new Error("Profil Jastiper harus disetujui sebelum membuka penawaran.");
    const file = form.get("foto");
    if (!(file instanceof File)) throw new Error("Foto penawaran wajib diunggah.");
    const fotoUrl = await simpanFotoPenawaran(file);
    let o;
    try {
      o = await J.buatOpenJastip(user.id, penawaranDariForm(form, fotoUrl));
    } catch (e) {
      await hapusFotoPenawaran(fotoUrl);
      throw e;
    }
    revalidatePath("/jastiper");
    return { id: o.id, status: o.status };
  });
}

/** Draft tamu tinggal di browser; permintaan yang dibagikan ke Jastiper wajib akun. */
export async function simpanDraftMintaTitipAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const file = form.get("foto");
    if (!(file instanceof File)) throw new Error("Foto referensi wajib diunggah.");
    const fotoUrl = await simpanFotoPenawaran(file);
    let o;
    try {
      o = await J.simpanDraftMintaTitip(penawaranDariForm(form, fotoUrl), "akun", user.id);
    } catch (e) {
      await hapusFotoPenawaran(fotoUrl);
      throw e;
    }
    return { id: o.id, status: o.status };
  });
}

export async function kirimPenawaranAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const file = form.get("foto");
    if (!(file instanceof File)) throw new Error("Foto penawaran wajib diunggah.");
    const fotoUrl = await simpanFotoPenawaran(file);
    let o;
    try {
      o = await J.kirimPenawaran(user.id, s(form, "request_id"), penawaranDariForm(form, fotoUrl));
    } catch (e) {
      await hapusFotoPenawaran(fotoUrl);
      throw e;
    }
    return { id: o.id, status: o.status };
  });
}

export async function ambilSlotAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const r = await J.terimaPenawaran(user.id, s(form, "offer_id"), s(form, "idem"));
    return { order_id: r.order.id, baru: r.baru };
  });
}

/** Pembayaran sandbox (Fase 0/1). G1 (provider) masih blocker → produksi ditolak. */
export async function bayarDanaSandboxAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    if (!modeSandbox()) throw new Error("Provider pembayaran Jastip (G1) belum diputus; hanya sandbox.");
    const order = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: s(form, "order_id") } });
    if (order.pemesan_id !== user.id) throw new Error("Hanya pemesan pesanan ini yang bisa membayar.");
    const tujuan = s(form, "tujuan") === "tambahan" ? TUJUAN_BAYAR.tambahan : TUJUAN_BAYAR.dana;
    return J.catatEventBayar({
      external_id: validIdem(s(form, "external_id")),
      order_id: s(form, "order_id"),
      amount: angkaFormJastip(form.get("amount"), "Nominal pembayaran"),
      tujuan,
      idem: validIdem(s(form, "idem")),
    });
  });
}

export async function ajukanHargaAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const r = await J.ajukanHarga(s(form, "order_id"), user.id, biayaDariForm(form), s(form, "alasan"), s(form, "idem"));
    return { status: r.order.status, baru: r.baru };
  });
}

export async function setujuiHargaAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const r = await J.setujuiHarga(s(form, "order_id"), user.id, s(form, "idem"));
    return r.status;
  });
}

export async function tolakHargaAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    return J.tolakHarga(s(form, "order_id"), user.id, s(form, "idem"));
  });
}

export async function mulaiBeliAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const o = await J.mulaiPembelian(s(form, "order_id"), user.id, s(form, "idem"));
    return { status: o.status, bukti_due_at: o.bukti_due_at?.toISOString() ?? null };
  });
}

export async function stokHabisRefundAction(form: FormData) {
  return run(async () => {
    const staff = await requireAdminUp();
    return J.tandaiStokHabisAtauRefund(s(form, "order_id"), s(form, "alasan"), s(form, "idem"), "admin", staff.userId!);
  });
}

export async function ajukanBatalPemesanAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const orderId = s(form, "order_id");
    const hasil = await J.ajukanBatalPemesan(orderId, user.id, s(form, "idem"));
    revalidatePath(`/jastiper/${orderId}`);
    return hasil;
  });
}

/** Bukti belum boleh mengubah status sebelum berkas tersimpan dan diproses oleh server. */
export async function unggahBuktiAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const file = form.get("foto");
    if (!(file instanceof File) || file.size === 0) throw new Error("Foto Bukti Beli wajib diunggah.");
    const orderId = s(form, "order_id");
    const idem = s(form, "idem") || `bukti-${orderId}-${Date.now()}`;
    const hasil = await simpanBuktiDariBerkas({
      orderId,
      jastiperUserId: user.id,
      file,
      kota: s(form, "kota") || null,
      provinsi: s(form, "provinsi") || null,
      idem,
    });
    revalidatePath(`/jastiper/${orderId}`);
    revalidatePath(`/jastiper/${orderId}/bukti`);
    return { id: hasil.proof.id, status: hasil.status, hash_file: hasil.proof.hash_file };
  });
}

export async function siapkanDuaPihakAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const h = await J.siapkanDuaPihak(s(form, "order_id"), user.id, s(form, "kode"), s(form, "idem"));
    return { id: h.id };
  });
}

export async function inputResiAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const file = form.get("resi_foto");
    if (!(file instanceof File) || file.size === 0) throw new Error("Foto resi wajib diunggah.");
    const orderId = s(form, "order_id");
    const r = await simpanResiDariBerkas({
      orderId, jastiperUserId: user.id, resi: s(form, "resi"), file, idem: s(form, "idem"),
    });
    revalidatePath(`/jastiper/${orderId}`);
    return { id: r.handover.id, baru: r.baru };
  });
}

export async function konfirmasiSerahAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    return J.konfirmasiSerah(s(form, "order_id"), user.id, s(form, "kode"), s(form, "idem"));
  });
}

export async function bukaSengketaAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const file = form.get("foto");
    if (!(file instanceof File) || file.size === 0) throw new Error("Foto bukti wajib diunggah.");
    const orderId = s(form, "order_id");
    const r = await simpanSengketaDariBerkas({
      orderId, userId: user.id, alasan: s(form, "alasan"), file,
      idem: validIdem(s(form, "idem")),
    });
    revalidatePath(`/jastiper/${orderId}`);
    return { id: r.dispute.id, status: r.dispute.status, baru: r.baru };
  });
}

export async function putusSengketaAction(form: FormData) {
  return run(async () => {
    await requireAdminUp();
    const staff = await getStaffSession();
    const keputusan = s(form, "keputusan") === "batal" ? "batal" : "sah";
    const pihak = (["pemesan", "jastiper", "tidak_ada"] as const).includes(
      s(form, "pihak_bersalah") as "pemesan" | "jastiper" | "tidak_ada"
    ) ? s(form, "pihak_bersalah") as "pemesan" | "jastiper" | "tidak_ada" : "tidak_ada";
    const r = await J.putusSengketa({
      dispute_id: s(form, "dispute_id"), adminUserId: staff.userId ?? "",
      admin: isAdminUp(staff.role), keputusan, pihak_bersalah: pihak,
      alasan: s(form, "alasan"), idem: validIdem(s(form, "idem")),
    });
    return { status: r.dispute.status };
  });
}

export async function ajukanPencairanAction(form: FormData) {
  return run(async () => {
    const user = await requireUser();
    const p = await J.ajukanPencairan({
      order_id: s(form, "order_id"), jastiperUserId: user.id,
      bank: s(form, "bank"), nomor: s(form, "nomor"), atas_nama: s(form, "atas_nama"),
      idem: validIdem(s(form, "idem")),
    });
    return { id: p.id, status: p.status };
  });
}

export async function tandaiCairAction(form: FormData) {
  return run(async () => {
    await requireAdminUp();
    const staff = await getStaffSession();
    const p = await J.tandaiCair(s(form, "payout_id"), staff.userId ?? "", s(form, "referensi"), s(form, "idem"));
    return { status: p.status };
  });
}

export async function tandaiBuktiTerlambatAction(form: FormData) {
  return run(async () => {
    await requireAdminUp();
    return J.tandaiBuktiTerlambat(s(form, "order_id"));
  });
}

export async function autoConfirmResiAction(form: FormData) {
  return run(async () => {
    await requireAdminUp();
    return J.autoConfirmResi(s(form, "order_id"));
  });
}

