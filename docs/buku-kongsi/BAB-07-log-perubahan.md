# BAB 07 — Log Perubahan (Bab aktif)

Setiap perubahan baru dicatat di sini sebagai Chapter berurutan (lihat format di [README](README.md)).

### Ch 7.1 — Buku Kongsi, titik rollback, laporan terkini
`commit 3b31848` · `tag kd-buku-kongsi` · 2026-10-05

- **Tujuan:** catatan perubahan berbentuk buku, kemampuan rollback per fase, laporan status.
- **Perubahan:**
  - `docs/buku-kongsi/` (README, BAB 00–07, LAMPIRAN-rollback) — isi Bab 01–04 diturunkan dari `git log --stat`.
  - 16 tag rollback annotated `kd-fase-a` … `kd-auth-google` pada commit lama (lokal, belum di-push).
  - `AGENTS.md`: BAGIAN 10 — aturan wajib-catat Buku Kongsi.
  - `.gitignore`: `graphify-out/` (peta Graphify lokal, tidak di-commit).
- **SQL:** —
- **Verifikasi:** `npx tsc --noEmit` ✅, `npm run lint` ✅, `git tag -l 'kd-*'` = 17 tag.
- **Rollback:** `kd-auth-google` (perubahan ini hanya dokumentasi).

### Ch 8.55 — Checkpoint publik Jastiper + deploy terisolasi
`commit d986d51` · `tag kd-jastiper-checkpoint` · 2026-12-05

> Catatan: branch rilis ini dicabang dari produksi `2ad75e7`. Chapter 8.2–8.54
> berada di branch pengembangan `main` dan tidak ikut dirilis.

- **Tujuan:** membuka halaman publik Jastiper tanpa membuka pembayaran uang nyata,
  dengan paket rilis terisolasi dari worktree pengembangan yang kotor.
- **Perubahan:** halaman/API/domain Jastiper, penyimpanan Bukti Beli privat, admin
  Jastiper, 11 migrasi aditif, adapter DOKU hold/release yang tetap ditolak di
  produksi, `sharp`, root Turbopack, dan build-before-migrate di `scripts/deploy.sh`.
  UI pesanan menyatakan pembayaran belum dibuka; `/jastiper/bayar/uji` = 404.
- **SQL:** `20261127000000_jastiper` s/d `20261205230000_jastip_refund_buy_lock`
  (11 migrasi, hanya tabel `jastip_*`/`jastiper_profiles`; tanpa drop/truncate).
  Diterapkan ke produksi setelah backup — 34/34 sinkron.
- **Verifikasi:** `tsc` 0, eslint 0, uji murni 52 assertion, guard uang nyata lulus,
  build 0; `/jastiper` publik 200, `/` dan `/lapak` 200, `/jastiper/bayar/uji` 404,
  webhook/order sandbox 503; PM2 online.
- **Rollback:** checkout `2ad75e7` lalu deploy ulang; tabel Jastip aditif boleh
  ditinggal. Backup: `/root/backups/kongsi/kongsi-pre-jastiper-20261205-101938.dump`
  (sha256 `f5a2ecd3…cea583`).
- **Batas:** refund/pencairan uang nyata dan UAT DOKU belum selesai; gate G5 dan
  aktivasi Hold/Release masih tertutup. Tidak ada uang nyata yang dipanggil.
- **Rincian:** `docs/jastiper/CHECKPOINT-DEPLOY-2026-12-05.md`.
