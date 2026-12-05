// Aturan pembagian dana pencairan Jastiper — MURNI, bisa diuji tanpa DB.
//
// Keputusan Tara 5 Des 2026:
// - D1/D4: Biaya Layanan Rp4.000 (+PPN bila KONGSI_PKP=true) adalah hak Kongsi.
// - D5: biaya transfer pencairan Rp2.500 ditanggung mitra.
//
// Dana yang ditahan pemesan = harga barang + jasa Jastiper + ongkir + Biaya Layanan.
// Yang menjadi hak mitra HANYA harga barang + jasa + ongkir. Dari hak itu dipotong biaya transfer;
// sisanya ditransfer ke rekening mitra. Biaya Layanan tidak pernah ikut ditransfer.

export type MasukanPencairan = {
  harga_barang: number;
  jasa_jastiper: number;
  ongkir: number;
  /** Biaya Layanan + PPN dari snapshot penawaran (hak Kongsi). */
  biaya_layanan: number;
  /** Snapshot lama mungkin punya biaya pembayaran; aturan baru mewajibkan 0. */
  biaya_pembayaran?: number;
  /** Saldo hold yang tercatat di pesanan/ledger. */
  dana_ditahan: number;
  biaya_transfer: number;
};

export type RincianPencairan = {
  /** harga barang + jasa + ongkir, sebelum biaya transfer. */
  hak_mitra: number;
  biaya_transfer: number;
  /** Nominal yang benar-benar ditransfer ke rekening mitra. */
  nominal_mitra: number;
  /** Bagian Kongsi (D1 + PPN). */
  biaya_layanan: number;
  /** Jumlah yang harus dilepas dari hold agar ledger tertutup penuh. */
  total_hold: number;
};

function uang(n: unknown, nama: string): number {
  const v = Number(n);
  if (!Number.isInteger(v) || v < 0) throw new Error(`${nama} wajib bilangan bulat rupiah ≥ 0.`);
  return v;
}

function uangPositif(n: unknown, nama: string): number {
  const v = uang(n, nama);
  if (v <= 0) throw new Error(`${nama} wajib lebih dari 0.`);
  return v;
}

/**
 * Hitung pembagian pencairan dan PASTIKAN hold tertutup penuh.
 * Melempar bila hak mitra tidak cukup menutup biaya transfer, atau bila rincian
 * tidak cocok dengan dana yang ditahan (mis. snapshot/ledger lama) — jangan mencairkan
 * dengan angka yang tidak bisa dipertanggungjawabkan.
 */
export function hitungPencairan(m: MasukanPencairan): RincianPencairan {
  const harga_barang = uangPositif(m.harga_barang, "Harga barang");
  const jasa_jastiper = uang(m.jasa_jastiper, "Jasa Jastiper");
  const ongkir = uang(m.ongkir, "Ongkir");
  const biaya_layanan = uang(m.biaya_layanan, "Biaya Layanan");
  const biaya_pembayaran = uang(m.biaya_pembayaran ?? 0, "Biaya pembayaran");
  const dana_ditahan = uang(m.dana_ditahan, "Dana ditahan");
  const biaya_transfer = uang(m.biaya_transfer, "Biaya transfer");

  if (biaya_pembayaran !== 0) {
    throw new Error(
      "Snapshot biaya pembayaran lama (≠ 0) tidak bisa dicairkan dengan aturan D3/D1 sekarang; " +
        "periksa/migrasikan penawaran tersebut sebelum pencairan.",
    );
  }

  const hak_mitra = harga_barang + jasa_jastiper + ongkir;
  if (hak_mitra <= biaya_transfer) {
    throw new Error(
      `Hak mitra Rp${hak_mitra.toLocaleString("id-ID")} tidak cukup menutup biaya transfer ` +
        `Rp${biaya_transfer.toLocaleString("id-ID")}; pencairan ditolak.`,
    );
  }

  const nominal_mitra = hak_mitra - biaya_transfer;
  const total_hold = nominal_mitra + biaya_transfer + biaya_layanan;
  if (total_hold !== dana_ditahan) {
    throw new Error(
      `Dana ditahan Rp${dana_ditahan.toLocaleString("id-ID")} tidak cocok dengan rincian ` +
        `(mitra Rp${nominal_mitra.toLocaleString("id-ID")} + transfer Rp${biaya_transfer.toLocaleString("id-ID")} ` +
        `+ Biaya Layanan Rp${biaya_layanan.toLocaleString("id-ID")} = Rp${total_hold.toLocaleString("id-ID")}). ` +
        "Periksa ledger/snapshot sebelum mencairkan.",
    );
  }

  return { hak_mitra, biaya_transfer, nominal_mitra, biaya_layanan, total_hold };
}
