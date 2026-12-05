// Form Jastiper memakai input type=number: terima hanya digit rupiah bulat.
// Tidak menghapus tanda minus, titik, atau huruf karena itu mengubah maksud input.
export function angkaFormJastip(value: FormDataEntryValue | null, nama: string, opsional = false): number {
  if (opsional && (value === null || value === "")) return 0;
  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) {
    throw new Error(`${nama} wajib angka bulat rupiah tanpa tanda atau pemisah.`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n > 2_147_483_647) {
    throw new Error(`${nama} melebihi batas angka sistem.`);
  }
  return n;
}
