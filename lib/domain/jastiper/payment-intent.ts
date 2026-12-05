// Aturan murni JastipPaymentIntent — tanpa DB, tanpa server-only, tanpa kredensial.
// Invoice beku: satu invoice per (pesanan, tahap, versi penawaran). Perubahan harga berulang
// memakai invoice tambahan ber-versi: <invoice>-T2, <invoice>-T3, dst.
// Nominal selalu rupiah bilangan bulat; bruto = neto dana Jastip + biaya DOKU pembeli.

import { METODE_AKTIF, rincianBayar, type Metode } from "@/lib/payment/biaya";

export type JenisIntentJastip = "pokok" | "tambahan";

export type RincianIntentJastip = {
  neto_dana: number;
  biaya_doku: number;
  bruto: number;
};

const AKHIR_INVOICE_TAMBAHAN = /-T\d+$/;

/** Metode yang boleh dipakai Dana Jastip: hanya QRIS/VA yang aktif di akun DOKU. */
export const METODE_INTENT: readonly Metode[] = METODE_AKTIF.filter(
  (m) => m.grup === "qris" || m.grup === "va",
);

export function pilihMetodeIntent(kode?: string | null): Metode {
  const s = String(kode ?? "").trim();
  if (s) {
    const m = METODE_AKTIF.find((x) => x.kode === s);
    if (!m) throw new Error("Metode pembayaran tidak aktif.");
    if (m.grup !== "qris" && m.grup !== "va") {
      throw new Error("Payment intent Jastip hanya untuk QRIS/VA.");
    }
    return m;
  }
  const awal = METODE_INTENT[0];
  if (!awal) throw new Error("Tidak ada metode QRIS/VA yang aktif.");
  return awal;
}

function versiSah(n: unknown, nama = "Versi penawaran"): number {
  const v = Number(n);
  if (!Number.isInteger(v) || v <= 0) throw new Error(`${nama} wajib bilangan bulat > 0.`);
  return v;
}

/**
 * Invoice payment intent. Pokok memakai invoice pesanan; tambahan menambahkan versi penawaran
 * agar perubahan harga berulang tidak menabrak unique (order_id, jenis, offer_version).
 */
export function invoiceIntent(
  invoice: string,
  jenis: JenisIntentJastip,
  offerVersion: number,
  attempt = 1,
): string {
  const dasar = String(invoice ?? "").trim();
  if (!dasar) throw new Error("Invoice pesanan wajib diisi.");
  const versi = versiSah(offerVersion);
  const percobaan = versiSah(attempt, "Nomor percobaan");

  if (jenis === "pokok") return percobaan === 1 ? dasar : `${dasar}-A${percobaan}`;
  if (jenis !== "tambahan") throw new Error('Jenis intent harus "pokok" atau "tambahan".');
  if (AKHIR_INVOICE_TAMBAHAN.test(dasar)) {
    throw new Error("Invoice dasar sudah berupa invoice tambahan; tidak boleh ditumpuk.");
  }
  const tambahan = `${dasar}-T${versi}`;
  return percobaan === 1 ? tambahan : `${tambahan}-A${percobaan}`;
}

/**
 * Hitung tagihan payment intent dari neto dana Jastip dan metode DOKU terpilih.
 * Hanya QRIS/VA (kartu & e-wallet tidak dipakai untuk Dana Jastip).
 * Biaya DOKU ditanggung pembeli; dana Jastip yang diterima tetap sebesar `neto`.
 */
export function rincianIntent(m: { neto: number; metode: string }): RincianIntentJastip {
  const neto = Number(m.neto);
  if (!Number.isSafeInteger(neto) || neto <= 0 || neto > 2_147_483_647) {
    throw new Error("Neto dana Jastip wajib bilangan bulat rupiah > 0 dalam batas sistem.");
  }

  const metode = pilihMetodeIntent(m.metode);
  const { total, biaya } = rincianBayar(neto, metode.kode);
  if (!Number.isSafeInteger(biaya) || biaya < 0 || !Number.isSafeInteger(total) || total > 2_147_483_647) {
    throw new Error("Tagihan DOKU melebihi batas angka sistem; kurangi nilai pesanan.");
  }
  return { neto_dana: neto, biaya_doku: biaya, bruto: total };
}
