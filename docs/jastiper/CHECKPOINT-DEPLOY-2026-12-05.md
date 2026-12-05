# Checkpoint Deploy Jastiper — 5 Desember 2026

**Status: TERPASANG DI PRODUKSI DENGAN PEMBAYARAN TERTUTUP.**
Tidak ada uang nyata, refund, atau pencairan yang dipanggil pada deploy ini.

## Identitas rilis

| Hal | Nilai |
|---|---|
| Situs | https://kongsidagang.store |
| Basis kode produksi sebelum rilis | `2ad75e7` |
| Commit rilis | `d986d51` — `feat(jastiper): checkpoint publik + pembayaran tertutup` |
| Tag rollback | `kd-jastiper-checkpoint` (annotated, peel `d986d51`) |
| Branch deploy | `deploy/jastiper-checkpoint-20261205` |
| Waktu deploy | 2026-12-05 ±10.20 UTC / 17.20 WIB |
| Log deploy VPS | `/tmp/kd-deploy-jastiper.log` |

Rilis dibuat dari **worktree terisolasi** yang dicabang dari `origin/main` (`2ad75e7`),
lalu hanya berkas Jastiper yang disalin. Worktree pengembangan yang kotor tidak diubah,
tidak di-`reset`, dan tidak di-`git add` seluruhnya.

## Cakupan yang dirilis

- Halaman publik: `/jastiper`, `/jastiper/[id]`, `/jastiper/buka`, `/jastiper/minta`,
  `/jastiper/permintaan`, `/jastiper/daftar`, Bukti Beli, dan serah terima.
- Aksi/API Jastiper: `app/actions/jastiper.ts`, `app/api/jastiper/**` (bukti privat,
  checkout, status, webhook uji), serta webhook DOKU bersama untuk invoice `JT-…`.
- Domain: `lib/domain/jastiper/**`, `lib/domain/jastiper-pembayaran.ts`,
  `lib/payment/jastiper-sandbox.ts`, `lib/queries-jastiper.ts`, `lib/storage/**`.
- Penyimpanan Bukti Beli privat + penolakan `/uploads/privat…` dan foto pending.
- Admin: `/admin/jastiper` dan menu di `AdminShell`.
- 11 migrasi Jastip (aditif) dan `lib/payment/doku.ts` (Request-Id, hold settlement,
  release adapter yang tetap ditolak di produksi).
- `next.config.ts` (root Turbopack) dan `sharp` untuk pemrosesan foto.
- `scripts/deploy.sh`: build **sebelum** `prisma migrate deploy`.

## Yang sengaja TIDAK dirilis

- Perubahan worktree lain: Barter (`tukar*.ts`, `klaim.ts`, `taksiran.ts`, `transfer.ts`),
  KiriminAja UAT, `cart.tsx`, `realtime.ts`, `juru-tunjuk`, `neraca`, `lelang/stream`,
  serta dokumen/transkrip yang tidak terkait.
- `lib/payment/doku-subaccount.ts` dan dokumen provider yang masih dikerjakan worker lain.
- Skrip uji `scripts/uji/jastiper/doku-subaccount.ts` (bergantung pada berkas di atas).

## Guard pembayaran (tetap tertutup)

- `pastikanAlurKeluarUangNyataSiap()` menolak Checkout DOKU di `NODE_ENV=production`
  sebelum payment intent dibuat; refund dan pencairan manual juga ditolak.
- `sandboxJastipAktif()` selalu `false` di produksi, bahkan bila `IZINKAN_MOCK=true`.
- `/jastiper/bayar` menampilkan “Gate produksi belum dibuka”.
- `/jastiper/bayar/uji` sekarang `notFound()` → HTTP 404 di produksi.
- Halaman pesanan menyembunyikan tombol bayar di produksi dan menampilkan
  “Pembayaran belum dibuka”.
- Nama env berikut **ABSENT** di VPS (nilai tidak pernah dicetak):
  `JASTIPER_GATE_DITANDATANGANI`, `JASTIPER_DOKU_HOLD_ACTIVE`,
  `JASTIPER_DOKU_RELEASE_ACTIVE`, `JASTIPER_DOKU_SETTLEMENT_BANK_ID`,
  `JASTIPER_MODE_SANDBOX`, `IZINKAN_MOCK`.

## Verifikasi sebelum deploy (worktree rilis)

| Perintah | Hasil |
|---|---|
| `npx tsc --noEmit --incremental false` | exit 0 |
| `npx eslint` 3 halaman yang diubah | exit 0 |
| `npx tsx scripts/uji/jastiper/murni.ts` | 52 assertion lulus |
| `NODE_ENV=production npx tsx --conditions=react-server scripts/uji/jastiper/guard-uang-nyata.ts` | lulus (checkout/sandbox/refund/pencairan ditolak) |
| `npm run build` | exit 0; route `/jastiper`, `/jastiper/bayar/uji`, `/admin/jastiper` terdaftar |
| `git diff --check` | exit 0 |

## Backup dan migrasi produksi

- Backup sebelum migrasi:
  `/root/backups/kongsi/kongsi-pre-jastiper-20261205-101938.dump` (mode 0600, 140K).
- SHA256: `f5a2ecd31219b823552855d28d29e315882927152696a8818c8ce47c4bcea583`.
- Integritas diperiksa dengan `pg_restore -l` (266 TOC entries, dbname `kongsi`).
- 11 migrasi Jastip diterapkan; **34/34** migrasi sinkron.
- Review SQL: hanya membuat/mengubah tabel `jastip_*`/`jastiper_profiles`, indeks,
  foreign key, check, dan trigger. Tidak ada `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`,
  atau `DELETE FROM` pada migrasi Jastip.
- 13 tabel Jastip terpasang: `jastiper_profiles`, `jastip_offers`, `jastip_orders`,
  `jastip_fund_transactions`, `jastip_payment_events`, `jastip_proofs`,
  `jastip_proof_access`, `jastip_handovers`, `jastip_disputes`, `jastip_payouts`,
  `jastip_payment_intents`, `jastip_refund_requests`, `jastip_settlement_releases`.

## Verifikasi produksi

| URL/uji | Hasil |
|---|---|
| `GET https://kongsidagang.store/` | 200 |
| `GET https://kongsidagang.store/lapak` | 200 |
| `GET https://kongsidagang.store/jastiper` (tamu) | 200 + banner checkpoint |
| `GET https://kongsidagang.store/jastiper/bayar` | 200 + “Gate produksi belum dibuka” |
| `GET https://kongsidagang.store/jastiper/bayar/uji` | 404 |
| `GET /jastiper/buka`, `/jastiper/minta` | 200 |
| `POST /api/jastiper/payment/checkout` tanpa sesi | 401 |
| `POST /api/jastiper/payment/webhook` | 503 (sandbox mati) |
| `POST /api/jastiper/payment/uji/order` | 503 (sandbox mati) |
| PM2 `kongsidagang` | online, HTTP lokal 200 |
| Screenshot | desktop `/jastiper`, mobile `/jastiper`, mobile `/jastiper/bayar` |

Screenshot disimpan di `/tmp/opencode/jastiper-shots/` pada mesin deployer
(tidak di-commit).

## Rollback

1. **Kode:** di VPS, `git checkout main` lalu `git checkout 2ad75e7`, kemudian
   `bash scripts/deploy.sh` (build dulu, migrasi tidak diulang karena sudah tercatat).
   Alternatif: `git revert --no-edit d986d51` pada branch baru.
2. **Tag:** `kd-jastiper-checkpoint` menunjuk rilis ini, bukan titik sebelumnya.
   Titik produksi sebelumnya adalah `2ad75e7`.
3. **Database:** migrasi bersifat aditif. Kode lama mengabaikan tabel `jastip_*`,
   jadi rollback kode tidak perlu menghapus tabel. Bila Tara meminta pembersihan,
   pulihkan dari dump di atas atau hapus 13 tabel Jastip secara manual **setelah**
   backup baru — jangan edit migrasi yang sudah diterapkan.
4. **Pembayaran:** tidak ada perubahan yang membuka uang nyata; rollback tidak
   memengaruhi transaksi DOKU yang sudah ada karena tidak ada Checkout Jastip
   produksi yang dibuat.

## Batas yang masih terbuka

- Refund eksternal dan pencairan bank Jastiper belum diuji end-to-end; UAT
  refund/payout belum siap. Karena itu Checkout uang nyata tetap ditolak.
- Aktivasi Hold & Release/Split Settlement/Refund Service pada akun DOKU Kongsi
  belum terbukti; gate G5 belum ditandatangani.
- Batas risiko, biaya, dan tenggat yang masih `<TBD>` belum diisi.
- Deploy ini membuktikan halaman publik, migrasi DB, dan guard penolakan; bukan
  kesiapan menerima uang.
