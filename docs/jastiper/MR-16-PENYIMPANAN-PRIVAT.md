# MR-16 — Penyimpanan privat Bukti Beli Jastiper

Tanggal: 5 Des 2026
Status: **kode + tes DB/browser lulus; BELUM di-deploy.** Menunggu provider pembayaran final,
angka bisnis Jastiper, dan gate rilis.

## Masalah

Sebelum perubahan ini `unggahBuktiAction` menerima `storage_key`, `hash_file`, dan `exif_dibuang`
dari klien lalu **tidak menyimpan berkas apa pun**. Artinya:

- Bukti bisa "dipalsukan": klien mengirim hash/EXIF palsu tanpa foto nyata.
- Tidak ada bukti yang bisa dibaca saat sengketa.
- Bila dipaksakan memakai `/uploads`, bukti privat (UU PDP) akan dapat diakses publik.

## Keputusan arsitektur

1. **Berkas asli wajib dikirim** (`File`) ke Server Action; klien tidak lagi menentukan hash/EXIF.
2. **Pemrosesan di server** (`sharp`): decode ulang + `rotate()` (auto-orient) + `flatten()` +
   encode JPEG ulang. Re-encode membuang seluruh EXIF/XMP/IPTC/GPS/perangkat/serial.
3. **Hash dihitung server** dari berkas **setelah** diproses (SHA-256), bukan dari klien.
4. **Folder privat terpisah**: `<UPLOAD_DIR>/privat/jastip/<order_id>/<uuid>.jpg`, mode `0600`.
   Tidak pernah menjadi URL publik.
5. **Route baca terotorisasi**: `GET /api/jastiper/bukti/[proofId]` → cek sesi → cek pihak
   (pemesan / Jastiper pemilik / Admin Sengketa) → catat audit `jastip_proof_access` → kirim byte
   dengan `Cache-Control: private, no-store`.
6. **Bersih-bersih**: berkas ditulis lebih dulu; bila transaksi DB gagal, bukan pemilik, order tidak
   ada, atau unggahan duplikat → berkas dihapus (tidak ada file yatim).
7. **Anti path traversal**: `order_id` divalidasi `^[A-Za-z0-9._-]{1,80}$`; `storage_key` hanya boleh
   di bawah `privat/jastip/`.
8. **Route `/uploads` publik menolak** seluruh prefix `privat`, termasuk pemisah terselubung `%2F`.

## Berkas yang berubah

| Berkas | Peran |
|---|---|
| `lib/storage/jastip-privat.ts` (baru) | proses sharp, simpan/baca/hapus, validasi key |
| `lib/domain/jastiper/bukti-berkas.ts` (baru) | orkestrasi simpan + hapus saat gagal/duplikat |
| `app/actions/jastiper.ts` | `unggahBuktiAction` memakai pipeline nyata |
| `app/api/jastiper/bukti/[proofId]/route.ts` | mengirim byte privat, bukan JSON metadata |
| `components/jastiper/UnggahBukti.tsx` | kirim `File`, tampilkan hash server, tautan hanya route terotorisasi |
| `app/uploads/[...path]/route.ts` | **perbaikan keamanan**: tolak `privat` + bypass `%2F` |
| `package.json` / lock | `sharp` dijadikan dependensi langsung |
| `scripts/uji/jastiper/bukti.ts` (baru) | uji DB 32 assertion |
| `scripts/uji/jastiper-ui-bukti.mjs` (baru) | uji browser + HTTP 18 assertion |

## Bukti verifikasi (5 Des 2026)

- `npx tsc --noEmit` → **exit 0**.
- `npx tsx --conditions=react-server scripts/uji/jastiper/bukti.ts` → **32/32 PASS, exit 0**.
  Termasuk: hash = SHA-256 berkas tersimpan, EXIF 224 byte → 0, akses pihak lain ditolak,
  audit tercatat, traversal ditolak, duplikat tidak menambah baris + berkas dihapus, transaksi
  gagal menghapus berkas yatim.
- `JASTIPER_UI_URL=http://localhost:3020 node scripts/uji/jastiper-ui-bukti.mjs` → **18/18 PASS, exit 0**.
  Termasuk: `/uploads/privat/...`, `%70rivat`, dan `privat%2F...` semuanya **404**; berkas publik
  biasa tetap **200**; route bukti tanpa sesi **401**; UI tidak memuat URL `/uploads`.
- `npx tsx scripts/uji/jastiper/murni.ts` → **32/0 PASS, exit 0**.
- `npx tsx --conditions=react-server scripts/uji/jastiper/db.ts` → **11/11 PASS, exit 0**.

## Catatan penting (bug yang ditemukan saat audit)

`app/uploads/[...path]/route.ts` sebelumnya hanya memeriksa `parts[0] === "privat"`. URL
`/uploads/privat%2Fjastip%2F...` membuat `parts[0]` menjadi `"privat/jastip/..."` sehingga lolos dan
**mengembalikan 200** untuk berkas privat. Perbaikan: segmen dipecah ulang pada `/` dan `\`, lalu
ditolak bila ada segmen `privat`, ditambah lapis kedua berbasis path hasil resolusi.

## Yang belum

- Retensi & penghapusan otomatis: `RETENSI_FOTO_HARI` masih `BUTUH KEPUTUSAN TARA`.
- Angka bisnis Jastiper (jasa, kuota, reputasi, retensi) belum ditandatangani → gate produksi tetap menolak.
- Migrasi `20261127000000_jastiper` sudah di-apply ke `kongsi_dev` saja; produksi belum.
- Deploy menunggu lampu hijau Tara.
