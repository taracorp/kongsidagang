// Validasi KUNCI foto privat Jastiper — murni, tanpa fs/sharp, bisa diuji tanpa DB.
//
// Klien TIDAK boleh menentukan storage_key sendiri. Setiap kunci yang masuk ke domain harus:
//   1. berada di bawah privat/jastip/ (bukan /uploads publik, bukan path lain),
//   2. folder order-nya PERSIS sama dengan order yang sedang diproses,
//   3. berjenis sesuai konteks (bukti | resi | sengketa),
//   4. berbentuk nama berkas yang dihasilkan server: <jenis>-<uuid>.jpg.
//
// Ini mencegah "bukti palsu" berupa kunci asing, kunci pesanan lain, atau traversal.

export type JenisFotoPrivat = "bukti" | "resi" | "sengketa";

const POLA = /^privat\/jastip\/([A-Za-z0-9._-]{1,80})\/(bukti|resi|sengketa)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/i;

export function kunciFotoSah(key: unknown, orderId: string, jenis: JenisFotoPrivat): boolean {
  const k = String(key ?? "").replace(/\\/g, "/").trim();
  if (!k || k.includes("..")) return false;
  const m = POLA.exec(k);
  if (!m) return false;
  return m[1] === String(orderId ?? "").trim() && m[2].toLowerCase() === jenis;
}
