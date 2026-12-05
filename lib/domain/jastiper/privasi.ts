// Metadata Bukti Beli — murni, bisa diuji tanpa DB (PRD §6).
// Lat/long presisi DILARANG; EXIF/perangkat/serial dibuang; captured_at berasal dari server.

const DILARANG = ["gps", "latitude", "longitude", "lat", "lng", "exif", "device", "serial", "make", "model", "accuracy"];

export type MetadataBersih = {
  kota: string | null;
  provinsi: string | null;
  hash_file: string;
  exif_dibuang: boolean;
};

/** Buang metadata sensitif; kembalikan hanya field yang boleh disimpan. */
export function bersihkanMetadata(meta: Record<string, unknown>): MetadataBersih {
  for (const k of Object.keys(meta)) {
    if (DILARANG.includes(k.toLowerCase())) delete meta[k];
  }
  const hash = String(meta.hash_file ?? "").trim();
  if (!/^[a-f0-9]{16,128}$/i.test(hash)) throw new Error("hash_file Bukti Beli tidak valid.");
  if (meta.exif_dibuang !== true) throw new Error("EXIF (GPS/perangkat/serial) wajib dibuang sebelum disimpan.");
  return {
    kota: meta.kota ? String(meta.kota).slice(0, 80) : null,
    provinsi: meta.provinsi ? String(meta.provinsi).slice(0, 80) : null,
    hash_file: hash,
    exif_dibuang: true,
  };
}

/** Waktu server saat upload, bukan waktu EXIF kamera. */
export function capturedAtServer(sekarang = new Date()): Date {
  return new Date(sekarang.getTime());
}
