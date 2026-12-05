// Aturan akses data Jastiper — MURNI, bisa diuji tanpa DB/sesi.
//
// Status/tagihan pembayaran hanya boleh dilihat oleh:
// - pemesan pesanan itu,
// - Jastiper pemilik pesanan itu,
// - admin atau ketua (pengurus).
// Peran "pewarta" (redaksi Kabar) TIDAK boleh melihat data pembayaran/pesanan.

export type PeranStafJastip = "pewarta" | "admin" | "ketua" | null | undefined;

export function bolehLihatStatusTagihan(a: {
  userId: string;
  /** jastip_orders.pemesan_id */
  orderPemesanId: string;
  /** jastip_orders.jastiper_id (id profil, bukan user id) */
  orderJastiperProfileId: string;
  /** jastiper_profiles.id milik user yang sedang login, null bila bukan Jastiper. */
  jastiperProfileId: string | null;
  staffRole: PeranStafJastip;
}): boolean {
  if (a.userId === a.orderPemesanId) return true;
  if (a.jastiperProfileId && a.jastiperProfileId === a.orderJastiperProfileId) return true;
  return a.staffRole === "admin" || a.staffRole === "ketua";
}

/**
 * Payout memuat data rekening mitra. Hanya profil Jastiper pemilik payout yang boleh
 * melihat/mengajukan ulang payout itu — termasuk pada jalur idempotensi.
 */
export function bolehKelolaPencairan(a: {
  /** jastiper_profiles.id milik user yang sedang login, null bila bukan Jastiper. */
  jastiperProfileId: string | null;
  /** jastip_payouts.jastiper_id. */
  payoutJastiperProfileId: string;
}): boolean {
  return Boolean(a.jastiperProfileId && a.jastiperProfileId === a.payoutJastiperProfileId);
}
