# MR-16B — Bukti Palsu Ditutup + Pembayaran Jastiper Berbasis DB

Tanggal: 5 Desember 2026 (WIB)
Status: **kode + uji selesai di `kongsi_dev`; belum dirilis.** Tidak ada push, deploy, migrasi produksi,
order, uang nyata, atau kredensial baru.

## Konteks

Arahan Tara: Jastiper adalah layanan publik dengan pembayaran nyata, bukan preview sandbox. Dua prioritas:

1. Tutup bug **bukti palsu**: `inputResiAction` dan `bukaSengketaAction` menerima kunci string dari klien
   tanpa berkas asli. Wajib memakai unggahan privat + validasi server setara MR-16, diuji DB dan HTTP.
2. Siapkan **pembayaran riil** memakai `lib/payment/doku.ts` dan DB Jastip per pesanan, bukan engine
   in-memory. Periksa tanda tangan webhook, nominal invoice, idempotensi, refund, pencairan, gate bisnis.

## Phase A — Bukti palsu ditutup

### Aturan kunci privat (`lib/domain/jastiper/kunci-privat.ts`)

Klien tidak boleh menentukan `storage_key`. Kunci sah harus:

- berada di bawah `privat/jastip/` (bukan `/uploads` publik),
- folder order **persis** sama dengan order yang diproses,
- berjenis sesuai konteks (`bukti` | `resi` | `sengketa`),
- berbentuk `<jenis>-<uuid>.jpg` yang dihasilkan server.

Validator murni (tanpa fs/DB) menolak: pesanan lain, jenis berbeda, traversal (`../../etc/passwd`),
dan kunci di luar `privat/jastip`.

### Alur berkas nyata

- `lib/storage/jastip-privat.ts` — `sharp` decode ulang + `rotate()` + `flatten()` + JPEG re-encode →
  EXIF/GPS/perangkat/serial hilang; SHA-256 dihitung server; simpan `0600`; guard path traversal.
  Ditambah `prosesDanSimpanFoto(file, orderId, jenis)` untuk `bukti`/`resi`/`sengketa`.
- `lib/domain/jastiper/bukti-berkas.ts` — simpan berkas → catat DB → **hapus berkas** bila transaksi
  gagal atau unggahan duplikat.
- `app/actions/jastiper.ts` — `inputResiAction` dan `bukaSengketaAction` sekarang menerima `File` asli
  (`resi_foto`, `foto`), bukan kunci string; `inputResi`/`bukaSengketa` memvalidasi kunci hasil server.

### Bug idempotensi yang ditemukan uji

Klik sengketa kedua dengan idempotency key berbeda gagal karena status order sudah `sengketa`.
Perbaikan: cek sengketa terbuka **sebelum** validasi status, sehingga dobel klik mengembalikan sengketa
yang sama (`lib/domain/jastiper/sengketa.ts`).

### Bukti uji Phase A

`npx tsx --conditions=react-server scripts/uji/jastiper/lampiran.ts` → **29/29 PASS, exit 0**.

Mencakup: validator menolak pesanan lain/jenis beda/traversal; `inputResi` menolak kunci sembarang;
`bukaSengketa` menolak traversal & kunci berjenis bukti; resi/sengketa dari berkas asli tersimpan
`0600`; EXIF hilang; duplikat tidak menambah baris & berkas yatim dihapus; bukan pihak → berkas dihapus.

## Phase B — Pembayaran Jastiper berbasis DB

### Modul (`lib/domain/jastiper/tagihan.ts`)

- Invoice **milik pesanan**: pokok = `jastip_orders.invoice` (unik), tambahan = `<invoice>-T`.
- `uraiInvoice` hanya mengenali `JT-…`; invoice lain (mis. `KD-BLJ-…`) tidak disentuh.
- `nominalTagihan` menghitung dari snapshot penawaran — klien tidak mengirim nominal.
- `buatTagihanJastip` wajib pemesan pesanan; memakai `lib/payment/doku.ts`; **menolak driver DOKU asli
  bila gate G5 belum ditandatangani**, sebelum jaringan.
- `prosesNotifikasiJastip` dipanggil **setelah** tanda tangan DOKU diverifikasi; status `SUCCESS`
  memakai `catatEventBayar` (nominal + idempotensi `external_id`), `FAILED`/`EXPIRED` dicatat tanpa
  mengubah dana, status salah → `ditolak` (bukan 500).

### Route

- `app/api/jastiper/payment/checkout/route.ts` — sesi wajib, tagihan DB per pesanan.
- `app/api/jastiper/payment/status/route.ts` — sesi + pihak (pemesan/Jastiper/admin), ringkasan + event.
- `app/api/doku/notifikasi/route.ts` — cabang `JT-…` setelah verifikasi tanda tangan; alur belanja/Saldo
  tidak berubah.

### Bukti uji Phase B

`npx tsx --conditions=react-server scripts/uji/jastiper/tagihan.ts` → **30/30 PASS, exit 0**.

Mencakup: invoice pokok/tambahan; nominal server; bukan pemesan ditolak; gate G5 memblokir DOKU asli;
nominal kurang → `ditolak` + dana tidak berubah + audit; lunas → `menunggu_pembelian`, `dibayar` dan
`dana_ditahan` = total, ledger masuk+ditahan; replay → `sudah` tanpa menggandakan; `FAILED` tidak
menyentuh dana; refund satu tindakan → `batal_refund` + dana 0 + ledger dikembalikan; pencairan ditolak
sebelum selesai; `D5` masih `<TBD>`; gate G5 belum ditandatangani.

`npx tsx --conditions=react-server scripts/uji/jastiper/doku-http.ts` → **12/12 PASS, exit 0**
(dev server `:3020`, `DOKU_CLIENT_ID/SECRET` uji, tanpa uang nyata):

- tanpa tanda tangan → **401**
- `client-id` salah → **401**
- body diubah setelah ditandatangani → **401**
- notifikasi bertanda tangan → **200**; nominal kurang → dana tidak bertambah + event `ditolak`
- lunas → status `menunggu_pembelian` + dana benar
- replay `request-id` → 200, ledger tidak bertambah
- `POST /api/jastiper/payment/checkout` tanpa sesi → **401**
- `GET /api/jastiper/payment/status` tanpa sesi → **401**

## Regresi (5 Des 2026, 06.4x–06.5x WIB)

| Uji | Hasil |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `scripts/uji/jastiper/murni.ts` | 32 assertion, exit 0 |
| `scripts/uji/jastiper/db.ts` | 11/11, exit 0 |
| `scripts/uji/jastiper/bukti.ts` | 32/32, exit 0 |
| `scripts/uji/jastiper/lampiran.ts` | 29/29, exit 0 |
| `scripts/uji/jastiper/tagihan.ts` | 30/30, exit 0 |
| `scripts/uji/jastiper/doku-http.ts` | 12/12, exit 0 |
| `scripts/uji/jastiper-payment/semua.ts` | PASS, exit 0 |
| `npm run build` | exit 0 |
| `git diff --check` | exit 0 |

## Berkas & SHA-256 (5 Des 2026)

```
9a9af902f47e8661f12fc87b64cb9799936cb5d14efd00458459723e78c46eff  lib/domain/jastiper/kunci-privat.ts
f654097291af7ea6857db3ab5a4fc8af61eddc9bc247cea80259343dd2766f7a  lib/storage/jastip-privat.ts
172ab40b48e6850f2d3a39e62b5fe6b4ae449d251ee42999feaf9defa05034e1  lib/domain/jastiper/bukti-berkas.ts
3c729a6f1d9ad816319c24e6708a993593e4d5ce7fabbdf3c7a3b191e8ec7af1  lib/domain/jastiper/serah.ts
113e0474dcdd582a6b262a6e269bf21c32a28398cd102fb332bd8550b9e1917c  lib/domain/jastiper/sengketa.ts
d038e3803deb1815231481f3acef0aeee33709d092922484345351ec154514e9  lib/domain/jastiper/tagihan.ts
ae46d9c5dee18f9c80c9f1dd104a07e4eaa0c19356cedef87c43ff10e82c1cb7  app/actions/jastiper.ts
d5f07d9d45cc1e113fc0950460b49af728d71595ed1fdddf03fba22520e2d8ce  app/api/jastiper/payment/checkout/route.ts
eaa61a295327973117aa9d0961aef412c4c6dbd3681c86a4a049fb230a3a2f4f  app/api/jastiper/payment/status/route.ts
6af90ac37276f69181760ab9b439fef4a442ccfb4671df7e7c9fab6bab15b38a  app/api/doku/notifikasi/route.ts
5f1e24f49178f355a34229ce5ea34a546d51d0e223303bc494a6e60bd47330d8  scripts/uji/jastiper/lampiran.ts
f9cc8cafcc3e298768f9301c7f769f9c10164d39fa91d451ff83d3a3aaf98811  scripts/uji/jastiper/tagihan.ts
5425b9209fac3f3b70328b5d33ceb3d0fe52baa44d752890fc50598250662c6e  scripts/uji/jastiper/doku-http.ts
```

## Batas klaim & yang belum dikerjakan

- **Belum ada pembayaran nyata.** Gate G5 belum ditandatangani; `D1–D5`, `E1`, `G1–G3` masih `<TBD>`.
  Uji memakai driver DOKU tiruan dan secret uji; tidak ada jaringan DOKU asli.
- **UI pembayaran nyata belum di-wire**: tombol bayar di `app/(kongsi)/jastiper/[id]/page.tsx` masih
  state demo. Route server sudah siap; pekerjaan UI = follow-up.
- **Refund & pencairan** diuji di level domain DB (refund satu tindakan; pencairan ditolak sebelum
  selesai). Transfer keluar nyata tetap ditahan sampai `D5` dan gate.
- Migrasi `20261127000000_jastiper` hanya ada di `kongsi_dev`; produksi `kongsi` belum.
- Kode Jastiper masih **untracked** di worktree ini (milik sesi lain), jadi belum ada commit kode.

## Blocker & pemilik

| Blocker | Pemilik |
|---|---|
| 12 angka bisnis Jastiper (`D1–D5`, `E1–E7`, dll.) masih `<TBD>` | Tara + Legal |
| Gate G5 belum ditandatangani → pembayaran nyata diblokir | Tara |
| 12 angka Jastiper belum ditandatangani (1/8 YES) | Tara + Legal |
| UAT KiriminAja belum APPROVED | Owner/CTO |
| Migrasi produksi & deploy | Tara |
| UI tombol bayar nyata | PM/CTO |
