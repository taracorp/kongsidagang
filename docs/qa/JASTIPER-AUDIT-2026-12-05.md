# Audit Jastiper — 5 Desember 2026

- Produksi `2ad75e7` masih mengembalikan HTTP 404 untuk `/jastiper`.
- Migrasi `20261127000000_jastiper` sudah tercatat selesai di `kongsi_dev`.
- `npx tsc --noEmit --incremental false` lulus.
- `npm run lint --silent` lulus setelah perbaikan skrip uji.
- `npx tsx scripts/uji/jastiper/murni.ts` lulus 32 assertion.
- `npx tsx --conditions=react-server scripts/uji/jastiper-payment/semua.ts` lulus.
- `npx tsx --conditions=react-server scripts/uji/jastiper/db.ts` lulus terhadap `kongsi_dev`, termasuk satu slot terakhir, replay webhook, refund idempoten, dan pelepasan kuota.
- MR-12 dan MR-14 lulus pada browser mobile dengan `LD_LIBRARY_PATH=/home/taradfs/.local/lib/kd-pwlibs node scripts/uji/jastiper-ui-mr12.mjs` dan `...mr14.mjs`. URL bawaan skrip diubah ke `localhost` karena Next.js dev memblokir websocket dari `127.0.0.1`.

## Temuan terbuka

- Aturan limit, biaya, dan tenggat dalam `lib/domain/jastiper/aturan.ts` masih `<TBD>`.
- Pembayaran di `lib/domain/jastiper-pembayaran.ts` masih simulasi dalam memori. Webhook di `app/api/jastiper/payment/webhook/route.ts` juga memakai jalur uji.
- Endpoint metadata Bukti Beli sempat mengembalikan `storage_key` internal; field itu dihapus. Adapter penyajian privat kemudian selesai di MR-16.
- `unggahBuktiAction` sempat menerima `storage_key`, hash, dan klaim penghapusan EXIF dari form tanpa menyimpan foto. MR-16 menggantinya dengan unggah berkas nyata dan pemrosesan server.
- Uji yang lulus membuktikan alur sandbox dan database development. Pembayaran uang nyata dan hasil transaksi di produksi masih belum terverifikasi.

## Audit lanjutan 5 Desember

- MR-16 menambahkan penyimpanan foto Bukti Beli privat, pemrosesan EXIF/GPS di server, dan route baca dengan otorisasi serta audit. Uji DB development, uji HTTP/browser, `tsc`, dan build lokal lulus. Lihat `docs/jastiper/MR-16-PENYIMPANAN-PRIVAT.md`.
- Uji HTTP menemukan bypass `/uploads/privat%2Fjastip%2F...` yang sempat mengembalikan 200 untuk berkas privat. Route publik sudah diperbaiki dan uji ulang menunjukkan 404 untuk bentuk URL tersebut.
- **Masih terbuka:** `inputResiAction` menerima `resi_foto_key` dari klien dan `bukaSengketaAction` menerima `foto_key` dari klien. Domain hanya memeriksa string tidak kosong; kedua jalur belum membuktikan foto benar-benar tersimpan. Temuan ini harus ditutup sebelum transaksi riil.
- **Masih terbuka:** halaman detail `/jastiper/[id]` dan bukti memakai data demonstrasi (`cariPenawaran`/`CONTOH_PENAWARAN`), belum membaca pesanan riil dari DB. Pembayaran tetap sandbox dalam memori; keputusan bisnis dan tinjauan privasi belum final.
- **Masih terbuka:** `validPenawaran` hanya memeriksa `foto_url` tidak kosong. Penawaran dapat mengaku memiliki foto tanpa unggahan yang diverifikasi server. Perlu upload penawaran nyata serta moderasi jenis barang sebelum listing publik.
- **Masih terbuka:** mode serah terima dua pihak menyimpan `kode`, tetapi `konfirmasiSerahAction` tidak meminta kode itu. Kedua akun hanya mengklik konfirmasi; rancangan handshake belum terbukti.
- **Status deploy:** produksi belum berubah. `scripts/deploy.sh` menjalankan `prisma migrate deploy`; migrasi produksi dan rilis Jastiper menunggu keputusan gate pemilik sesuai `AGENTS.md` dan `docs/product/KEPUTUSAN-BISNIS.md`.

## Audit adapter DOKU yang sedang dibangun (belum lulus gate)

- Tara memilih **layanan publik dengan pembayaran nyata** dan menyetujui Biaya Layanan Rp4.000 (+PPN bila PKP), biaya DOKU ditanggung pemesan, serta biaya transfer pencairan Rp2.500 (5 Des 2026). Tara menegaskan mitra Jastiper menentukan harga, ongkos jasa, kuota, dan jadwal penawarannya. Keputusan dicatat di `docs/product/KEPUTUSAN-BISNIS.md`.

- `app/api/jastiper/payment/status/route.ts` saat ini membolehkan setiap akun yang memiliki baris `staffRole` membaca status pembayaran semua pesanan. Periksa peran admin dengan `isAdminUp`, bukan `Boolean(staff)`.
- `lib/domain/jastiper/tagihan.ts` perlu membuktikan replay notifikasi `SUCCESS` dengan `request-id` baru untuk invoice sama tetap idempoten dan tidak membuat webhook gagal. Perlu cek ketat invoice + nominal + status transaksi DOKU.
- Metode pembayaran perlu daftar putih sesuai risiko chargeback. Biaya DOKU yang ditanggung pemesan harus dihitung server menurut metode terpilih sebelum checkout. Nilai `offer.total` dan invoice harus konsisten.
- `app/actions/jastiper.ts:biayaDariForm` menerima `biaya_pembayaran` dari form mitra; `hitungBiaya` mempercayai angka itu. Mitra dapat menaikkan biaya yang ditampilkan sebagai biaya DOKU. Hapus input ini dari mitra dan hitung di server saat pemesan memilih metode pembayaran.
- Pencairan dan refund baru bergerak di ledger Jastip. Sebelum uang nyata, harus dibuktikan transfer keluar/refund eksternal serta rekonsiliasinya; jangan menandai dana keluar hanya karena admin mengisi referensi.
- Status `dana_ditahan` di DB bukan bukti bahwa penyedia pembayaran menahan dana pada rekening/produk yang sesuai. Tinjau kontrak DOKU, settlement, refund per metode, dan kebutuhan hukum model marketplace Jastiper sebelum gate G5. Rujukan awal: https://developers.doku.com/accept-payments/finance-and-settlement/split-settlement dan https://www.bi.go.id/id/publikasi/peraturan/Pages/PBI_230621.aspx .

## Pembaruan hasil audit langsung di repo — 5 Desember

Temuan lama di atas adalah catatan historis; status terakhir sebagai berikut:

- Halaman detail, Bukti Beli, dan serah terima sudah membaca DB dan memakai Server Action.
  Foto penawaran publik diunggah sebagai JPEG tanpa EXIF; input resi/sengketa disimpan dari
  berkas asli. Kode serah dua pihak diverifikasi. Form Open Jastip, Minta Titip, antrean
  permintaan, dan jawaban Jastiper sudah tersambung. Validasi URL foto yang sempat memblokir
  mode produksi sudah diperbaiki; tautan kabar pesanan dan pencairan memakai `/jastiper/[id]`.
- Ada penolakan transaksi diri sendiri pada pengambilan slot. Uji keamanan 18 assertion,
  uji foto, TypeScript, lint file terkait, dan build Next.js lulus. HTTP lokal `/jastiper`,
  `/jastiper/buka`, `/jastiper/minta`, `/jastiper/permintaan` = 200; ID permintaan palsu = 404.
- Intent DOKU tersimpan di DB development dengan retry invoice baru dan penolakan callback
  SUCCESS invoice lama. Migrasi intent/attempt **belum** diterapkan ke produksi.
- **Pemblokir rilis uang nyata:** refund eksternal dan pencairan bank masih dibukukan manual di
  ledger tanpa verifikasi keberhasilan penyedia/bank; callback terlambat setelah invoice gagal
  butuh rekonsiliasi. Batas risiko/reputasi/tenggat masih `<TBD>`, privasi foto dan moderasi
  barang belum disahkan, gate G5 belum ditandatangani. `scripts/deploy.sh` menjalankan migrasi
  produksi, sehingga tidak dijalankan pada audit ini.
- Guard produksi sekarang menolak refund dan pencairan yang hanya bergerak di ledger; uji tanpa
  DB membuktikan dua jalur tersebut ditolak. Ini mencegah status palsu, tetapi transaksi uang
  nyata tetap belum boleh dibuka sampai integrasi eksternal selesai.
- Checkout Jastiper kini meminta DOKU Hold & Release Settlement dan menyimpan Request-Id
  provider. Ini baru permintaan pada API; bukti provider benar-benar menahan settlement dan
  kemampuan release/refund/payout masih harus diuji pada akun DOKU yang fiturnya aktif.
  Migrasi `20261205120000_jastip_provider_request_id` hanya ada di DB development.
  Dokumentasi DOKU: https://developers.doku.com/accept-payments/finance-and-settlement/hold-and-release-settlement
  menjelaskan flag `additional_info.hold_settlement`, status `HOLD` di Back Office, dan API
  release. Dokumentasi https://developers.doku.com/accept-payments/finance-and-settlement/split-settlement
  menyebut rekening settlement mitra perlu didaftarkan dan diverifikasi; fitur ini belum
  dibuktikan aktif pada akun Kongsi.
- Risiko timeout Checkout ganda ditutup: `Request-Id` disimpan sebelum panggilan API dan
  status `menyiapkan` dipertahankan bila respons DOKU tidak pasti. Retry tidak boleh membuat
  invoice kedua sampai rekonsiliasi; callback SUCCESS sah masih dapat melunasi invoice yang
  tertahan. Admin kini bisa memeriksa status invoice tertahan lewat API DOKU di Kantor Kongsi;
  PENDING tetap ditahan dan SUCCESS dengan nominal cocok diproses satu kali. Kegagalan
  layanan DOKU/UNKNOWN tetap memerlukan investigasi operator.
- Rancangan privasi dan barang ada di `docs/product/SKEMA-PRIVASI-DAN-BARANG-JASTIPER.md`.
  Listing produksi sekarang menunggu moderasi admin; keputusan/alasannya tersimpan.
  Foto pending ditolak untuk tamu melalui route unggahan. Migrasi moderasi hanya ada di
  database development; penerapan produksi masih menunggu gate.

## Checkpoint 09.21 WIB

- `npx prisma migrate status`: 28 migrasi sinkron di `kongsi_dev`; produksi `/jastiper` masih HTTP 404.
- Uji DB moderasi diperluas: permintaan pending tidak masuk antrean, permintaan disetujui tampil, jawaban pending tersembunyi dari pemesan, jawaban ditolak membuka permintaan lagi. Lulus.
- Pembacaan `biaya_pembayaran` dari FormData mitra dihapus. Kalkulator server memang sudah mengabaikannya; kini kontrak action juga bersih.
- `npx tsc --noEmit --incremental false`, eslint dua file terkait, dan `git diff --check` lulus.
- Laporan 30 menit sebelumnya menyebut intent DOKU dan UI masih demo; status itu sudah kedaluwarsa. Intent DB dan halaman berbasis DB sudah tersedia pada development. Pembayaran nyata tetap diblokir karena Hold & Release, refund, payout, legal, dan gate G5 belum terbukti/tuntas.

## Audit profil dan settlement

- Pengurus sebelumnya dapat mengaktifkan profil Jastiper miliknya sendiri. Server Action kini memanggil guard DB yang menolak tinjauan diri, mengunci syarat `status=calon` dalam update, dan menolak persetujuan ulang. Uji DB `scripts/uji/jastiper/persetujuan-profil.ts`, TypeScript, dan eslint lulus.
- `docs/product/VERIFIKASI-DOKU-JASTIPER.md` menjabarkan bukti aktivasi dan UAT per metode. Dokumentasi resmi DOKU memperjelas bahwa API release mengurus satu transaksi dan settlement H+1; Split Settlement perlu aktivasi dan rekening mitra terverifikasi. Belum ada bukti akun Kongsi memenuhi syarat itu.

## Audit release dan pencairan lanjutan

- Pencairan sandbox kini menolak pengurus yang juga penerima payout menandai transfer miliknya sendiri sebagai dibayar. Uji DB tagihan menegaskan payout tetap `antri`; TypeScript dan lint lulus. Jalur uang nyata tetap tertutup.
- Adapter `DokuDriver.lepasSettlement` mengirim payload release yang sesuai dokumentasi DOKU, memverifikasi tanda tangan respons, invoice, bruto, `original_request_id`, tanggal dan nominal settlement. Uji fake HTTP membuktikan respons nominal salah/tanda tangan rusak ditolak serta gate endpoint produksi tertutup. Belum terhubung ke DB pesanan dan belum ada uji akun DOKU atau transfer bank nyata.
- `npm run build` lulus dan mencantumkan route `/jastiper` serta `/admin/jastiper`; ada peringatan NFT tracing lama dari `lib/uploads.ts`, tanpa kegagalan build. `graphify update .` lulus. Situs produksi tetap `/jastiper` 404.

## Checkpoint catatan release dan konflik kepentingan

- Aksi refund admin kini menolak bila admin adalah pemesan atau Jastiper pesanan itu. Uji DB membuktikan status dan dana tidak berubah setelah kedua penolakan.
- Migrasi `20261205180000_jastip_settlement_release` diterapkan hanya pada `kongsi_dev` setelah backup `/home/taradfs/.local/share/kd-backups/jastiper-release-predev-20261205.dump` (SHA256 `8a54e6d445c4f90efb686c1e150c6cbf213920e6795c92fd42e2f7f5ad09c184`, mode 0600). `prisma migrate status`: 29 migrasi sinkron di dev.
- `siapkanReleaseIntent` hanya menyiapkan catatan, belum memanggil DOKU. Ia memerlukan invoice lunas, pesanan selesai, payout antre, tanpa sengketa, admin bukan pihak pesanan, lalu membuat satu Request-Id release. Uji DB membuktikan pengulangan mempertahankan ID, rekening tak bisa diganti, dan trigger SQL menolak perubahan ID.
- Pemanggilan adapter pada akun DOKU nyata, rekonsiliasi timeout di Back Office, settlement bank, refund Checkout dan payout mitra tetap belum teruji; tidak ada migrasi/deploy produksi.

## Checkpoint orkestrasi release

- `kirimReleaseTercatat` mengklaim satu catatan release sebagai `tidak_pasti` sebelum memanggil provider. Uji DB dengan driver palsu membuktikan respons cocok menjadi `diterima`, klik ulang tidak memanggil provider, timeout tetap `tidak_pasti`, dan retry otomatis ditolak. Validasi status pesanan, invoice, payout, sengketa, dan konflik kepentingan diperiksa lagi tepat sebelum klaim.
- Fungsi belum diekspos sebagai Server Action atau tombol admin. Status `diterima` berarti API DOKU menerima release, bukan bukti mutasi bank; status `tidak_pasti` membutuhkan rekonsiliasi operator yang belum dibuat. Produksi tetap tertutup.

## Bug uang: kenaikan harga berulang (T2/T3/T4)

- Sebelumnya `setujuiHarga` membandingkan selisih harga baru dengan `tambahan_dibayar` kumulatif. Setelah T2 lunas, angka itu bisa melunasi T3 tanpa pembayaran T3. `setuju_harga_at` juga tidak direset saat versi baru diajukan, sehingga callback T3 dapat dianggap sudah disetujui. Ringkasan status mengurangi tagihan baru dengan tambahan kumulatif dan dapat menampilkan nilai salah/negatif.
- Sekarang tiap versi harga menghapus persetujuan versi lama. Kelanjutan pembelian menuntut `dana_ditahan >= total` versi baru; callback tambahan menolak bila hold + neto tidak sama dengan total baru. Ringkasan hanya menunjukkan tambahan yang masih kurang dari dana tertahan saat status menunggu persetujuan.
- Uji DB T2/T3/T4 lulus: Rp6.000 lalu Rp3.000 lalu Rp2.000, persetujuan baru wajib tiap versi, dan bayar T4 sebelum setuju tetap menunggu. TypeScript dan lint terkait lulus. Ini membuktikan alur DB development, bukan DOKU/uang nyata.
- Build pertama sesudah patch gagal pada resolver font internal Turbopack karena root otomatis memilih `package-lock.json` di direktori induk. `next.config.ts` kini menetapkan root ke repo standalone sesuai dokumentasi Next.js 16; build ulang lulus, tanpa peringatan root ganda. Peringatan NFT tracing dari `lib/uploads.ts` masih ada tetapi build selesai.

## Validasi angka dari form Jastiper

- `toInt` umum menghapus semua karakter selain digit; `-100` dari form bisa berubah menjadi `100`. Aksi Jastiper kini memakai parser khusus yang menolak minus, desimal, eksponen, pemisah, input berkas, dan angka di luar kapasitas `Int` database.
- Kalkulator penawaran menolak total yang melampaui kapasitas kolom. Kalkulator intent DOKU menolak bruto yang melewati kapasitas itu setelah biaya metode pembayaran ditambahkan.
- `scripts/uji/jastiper/input-angka.ts`, uji DB/mock payment intent, TypeScript, lint file terkait, dan build Next.js lulus. Pembayaran uang nyata masih belum diuji.
- Pemeriksaan VPS 5 Des: `/jastiper` masih HTTP 404. `.env` produksi memiliki kredensial DOKU umum, tetapi tidak memuat `JASTIPER_GATE_DITANDATANGANI`, `JASTIPER_DOKU_HOLD_ACTIVE`, `JASTIPER_DOKU_RELEASE_ACTIVE`, atau `JASTIPER_DOKU_SETTLEMENT_BANK_ID`. Ini tidak membuktikan status aktivasi layanan di Back Office DOKU; gate uang nyata tetap tertutup.

## Release pesanan dengan banyak invoice

- Persiapan release kini memeriksa seluruh intent satu pesanan dalam satu transaksi DB: invoice pokok dan setiap tambahan yang lunas harus punya Request-Id Checkout, total neto harus sama dengan dana ditahan, invoice aktif yang belum lunas ditolak, dan rekening semua release harus sama. Attempt batal/kedaluwarsa tidak dilepas.
- Fungsi kirim per intent juga memeriksa semua release pesanan sebelum HTTP. Uji negatif menghapus satu catatan tambahan: pengiriman ditolak dan penyedia tiruan tidak dipanggil. Pemanggilan ulang persiapan membuat tepat satu catatan yang hilang; status `tidak_pasti` tidak direset atau dikirim ulang.
- Uji DB `scripts/uji/jastiper/tagihan.ts` lulus untuk pokok + T2 + T3 + T4, konflik kepentingan, Request-Id hilang, rekening berubah, timeout, serta invoice tambahan belum lunas. `npx tsc --noEmit --incremental false`, eslint file terkait, dan build Next.js lulus. Tidak ada HTTP DOKU nyata, verifikasi settlement bank, atau deploy produksi.

## Insiden log alat dan rotasi kredensial DB

- Satu perintah audit OpenCode mencetak nilai `DATABASE_URL` development ke log alat. Pemeriksaan tanpa menampilkan nilai memastikan role dan sandi yang sama dipakai oleh database produksi; nama database berbeda. Nilai rahasia tidak disalin ke dokumen audit.
- Sandi role DB diputar di VPS dan konfigurasi `.env` produksi serta `.env.local` development diperbarui. Percobaan awal otomatis rollback karena pemeriksaan kesehatan terlalu cepat setelah PM2 restart; percobaan kedua menunggu aplikasi siap dan berhasil. Berkas sementara pembawa sandi baru dihapus.
- Verifikasi sesudah rotasi: `npx prisma migrate status` lokal menunjukkan 29/29 migrasi dev sinkron; perintah sama di VPS menunjukkan 23/23 migrasi produksi sinkron pada kode produksi yang masih lama. Beranda dan `/lapak` publik HTTP 200. Ini perbaikan keamanan konfigurasi, bukan deploy Jastiper atau migrasi produksi.

## Koreksi alur refund uang nyata

- Audit dokumentasi resmi DOKU menemukan bahwa refund transaksi nonkartu dapat memakai rekening bank/DOKU e-Wallet melalui disbursement atau Refund Service; alur itu dapat membutuhkan deposit, data penerima, atau tautan yang diisi pembeli. MDR/biaya lain tidak dikembalikan DOKU. Sumber dan pertanyaan aktivasi akun dicatat di `docs/product/VERIFIKASI-DOKU-JASTIPER.md`.
- PRD semula menganggap satu transaksi DB dapat sekaligus membatalkan pesanan dan menyelesaikan refund uang nyata. Itu hanya berlaku untuk simulasi internal. Spesifikasi produksi diperbaiki: satu klik mengajukan refund dan membekukan release; ledger/status “dikembalikan” menunggu bukti penyedia dan rekonsiliasi penerima. Kode produksi saat ini tetap menolak refund berbayar, sehingga belum ada klaim uang kembali yang salah.
- **Belum selesai pada checkpoint ini:** endpoint/aktivasi refund untuk Checkout akun Kongsi, biaya yang ditanggung pihak mana, persetujuan data rekening pembeli, persistensi permintaan refund, rekonsiliasi, uji refund penuh/sebagian dan timeout, serta UI status menunggu. Persistensi permintaan dan UI status kemudian ditambah pada Chapter 7.37; refund provider dan rekonsiliasi masih terbuka. Jangan aktifkan pembayaran nyata sebelum ini lulus.

## Guard pembayaran tiruan di produksi

- Audit menemukan `IZINKAN_MOCK=true` global sebelumnya dapat membuka jalur sandbox Jastiper dalam proses produksi dan memilih driver DOKU tiruan. Konfigurasi itu tidak aktif pada VPS saat diperiksa, tetapi kode harus tetap aman bila saklar fitur lain keliru diaktifkan.
- `sandboxJastipAktif()` dan `modeSandbox()` kini selalu salah pada `NODE_ENV=production`; checkout Jastiper menolak driver `tiruan` sebelum invoice DB dibuat. Uji produksi dengan `IZINKAN_MOCK=true`, `DOKU_MOCK=true`, dan `JASTIPER_MODE_SANDBOX=true` menegaskan penolakan. Uji DB juga membuktikan tidak ada payment intent baru; uji murni 52 assertion, TypeScript, lint terkait, dan build Next.js lulus.
- Tunnel SSH development sempat mati saat uji pertama dan telah dipulihkan; 29 migrasi dev sinkron dan uji DB tagihan dijalankan ulang hingga lulus. Produksi tetap belum menerima kode Jastiper.

## Pemeriksaan dokumen akun dan kebijakan (5 Desember 2026)

- Pencarian Google Drive yang terhubung untuk `DOKU`, `Kongsi Dagang`, dan `Jastiper` tidak menemukan bukti aktivasi Hold & Release, Split Settlement/payout, atau Refund Service **akun Kongsi**. Gmail connector mengembalikan `USER_NOT_LOGGED_IN`. Ini bukan bukti layanan tidak aktif; statusnya tetap **belum terverifikasi**.
- Skema privasi dan barang terlarang dibuat di `docs/product/SKEMA-PRIVASI-DAN-BARANG-JASTIPER.md`. Usulan 90 hari diperjelas sebagai batas akses rutin, bukan hapus otomatis; PP 80/2019 Pasal 25 memerlukan penilaian klasifikasi data transaksi sebelum jadwal hapus disahkan.
- `git diff --check` lulus. `GET https://kongsidagang.store/jastiper` masih HTTP **404**. Tidak ada migrasi atau deploy produksi pada pemeriksaan ini.
- Panduan resmi DOKU menyatakan refund nonkartu baru diproses setelah settlement; permintaan sebelum settlement menunggu. Karena Jastiper memakai Hold & Release, pembatalan invoice yang masih `HOLD` adalah uji provider tersendiri. Gate verifikasi DOKU ditambah agar tidak mengasumsikan refund langsung dari dana yang ditahan.
- Audit callback menemukan invoice dan nominal diperiksa, tetapi `transaction.original_request_id` belum dicocokkan dengan Request-Id Checkout yang dibekukan di intent. Route notifikasi sekarang meneruskan field itu; domain menolak notifikasi lunas/gagal yang identitas asalnya kosong atau berbeda untuk intent DOKU nyata. Rekonsiliasi status internal menyertakan ID asal tersimpan. Uji DB negatif dan positif, TypeScript, lint terkait, build Next.js (route Jastiper terdaftar), `git diff --check`, dan `graphify update .` lulus. Build masih memberi peringatan NFT tracing lama pada `lib/uploads.ts` tanpa kegagalan.
- Audit lanjutan: penolakan callback karena ID asal kini persisten sebagai event audit. Nominal callback di luar `INTEGER` PostgreSQL ditolak tanpa 500. `FAILED`/`EXPIRED` nominal nol tidak lagi menutup invoice; event audit menyimpan nol sesuai payload, bukan mengarang nominal bruto. Dua rangkaian uji DB (`tagihan.ts` dan `payment-intent.ts`), TypeScript, lint terkait, build Next.js, dan `graphify update .` lulus. Ini membuktikan perilaku lokal/DB, bukan UAT DOKU nyata.
- Pemeriksaan ulang VPS hanya menemukan nama kunci DOKU umum (`DOKU_BASE_URL`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`) dan mode URL bukan sandbox; tidak ada saklar Jastiper Hold/Release/G5 atau kredensial payout/refund khusus. Nilai rahasia tidak dicetak. Audit `lib/domain/transfer.ts` menunjukkan Transfer Keluar existing masih penandaan manual berdasarkan referensi yang diketik pengurus tanpa bukti mutasi bank persisten; belum memenuhi rekonsiliasi pencairan Jastiper uang nyata. Temuan diperinci di `docs/product/VERIFIKASI-DOKU-JASTIPER.md`.
- Celah moderasi draft Minta Titip ditutup: `status=draf` saja tidak cukup untuk publik; query antrean/detail, foto `/uploads`, dan aksi Jastiper kini mensyaratkan `moderasi_at`. Uji DB dan HTTP lokal membuktikan draft tanpa moderasi/foto pending = 404, foto penawaran disetujui = 200. `npx tsc --noEmit --incremental false`, eslint file terkait, build Next.js, `graphify update .`, dan `git diff --check` lulus. Server dev lokal dimatikan setelah uji.
- Cek status DOKU setelah timeout sebelumnya hanya memakai status dan nominal. Adapter sekarang meneruskan invoice dan `original_request_id`; rekonsiliasi menolak status akhir dengan ID asal/invoice/bruto yang salah. Uji DB mencakup tiga kasus negatif dan pembayaran sah, tanpa jaringan DOKU; TypeScript, lint, build Next.js, dan `graphify update .` lulus. Bukti source API: https://developers.doku.com/get-started-with-doku-api/check-status-api/non-snap .
- Permintaan refund berbayar sekarang disimpan sekali per pesanan di `jastip_refund_requests` dan membekukan pencairan. Layar pesanan menyebut dana masih ditahan; tombol pembatalan tersedia bagi pemesan sebelum pembelian. Ledger tidak berubah sampai refund penyedia serta penerimaan pembeli terverifikasi. Uji DB membuktikan idempotensi, larangan pembelian, larangan akses akun lain, dan tidak ada mutasi refund palsu. Migrasi diterapkan hanya di `kongsi_dev` (30/30); tidak ada refund nyata atau deploy produksi. Integrasi provider serta rekonsiliasi masih terbuka.
- Audit callback terlambat: pembatalan tanpa dana kini ditolak bila intent DOKU pernah dibuat, supaya pembayaran yang datang setelah klik batal tidak menjadi uang tanpa pesanan. Uji DB dengan intent aktif membuktikan penolakan; admin perlu rekonsiliasi status provider sebelum kasus ini diselesaikan. Build Next.js lulus dengan peringatan NFT tracing lama pada `lib/uploads.ts`.
- Permintaan refund berbayar juga ditolak sementara tagihan tambahan DOKU masih aktif, agar nominal snapshot refund tidak tertinggal ketika callback tambahan masuk. Penguncian transaksi DB dan uji balapan menyusul pada checkpoint berikutnya; rekonsiliasi provider tetap diperlukan sebelum uang nyata dibuka.
- Balapan insert tagihan versus refund sekarang diserialkan lewat trigger DB yang mengunci baris pesanan. Migrasi `20261205200000_jastip_refund_intent_lock` diterapkan hanya di `kongsi_dev` (31/31). Uji bersamaan membuktikan tepat satu insert berhasil; uji DB tagihan existing lulus. Rekonsiliasi provider tetap dibutuhkan untuk tagihan yang sudah pernah dikirim ke DOKU dan belum pasti berakhir.
- Balapan kedua, pembatalan tanpa dana versus pembuatan Checkout nyata, ditutup dengan trigger status/intent pada migrasi `20261205210000_jastip_cancel_checkout_lock` (32/32 hanya development). Uji concurrent menunjukkan tepat satu aksi menang dan tidak ada pesanan `batal_refund` yang sekaligus punya intent nyata. DOKU nyata dan migrasi produksi masih belum diuji.
- Regresi uji tagihan menunjukkan trigger batal awal terlalu luas untuk refund sandbox berbayar yang memakai Request-Id tiruan. Migrasi `20261205220000_jastip_cancel_checkout_scope` membatasi larangan DB pada pembatalan **tanpa dana**; refund berbayar uang nyata tetap menunggu penyedia. Sesudahnya uji balapan refund/intent, balapan batal/Checkout, dan seluruh uji DB tagihan lulus. `prisma migrate status`: 33/33 development; produksi tidak berubah.
- Antrean admin kini menampilkan refund `menunggu_provider` beserta nominal snapshot dan alasan tanpa menyediakan aksi yang mengaku dana telah kembali. Detail pesanan mengizinkan admin/ketua yang lolos cek peran server melihat kasusnya; tindakan pembeli/Jastiper tidak ditampilkan untuk peran admin. Integrasi refund eksternal dan bukti penerima masih belum tersedia.
- Audit adapter Checkout: sebelumnya URL HTTP 200 diterima tanpa mencocokkan invoice/nominal respons dengan permintaan, dan waktu kedaluwarsa dihitung dari jam server. Sekarang invoice, nominal, pesan sukses, URL HTTPS, dan `expired_date` WIB resmi divalidasi. Uji fake HTTP menolak invoice/nominal/tanggal salah. Ini tetap bukan UAT akun DOKU Kongsi.
- Audit RC-03 menemukan aksi mulai beli hanya memeriksa pembekuan dana sebelum transaksi; refund yang masuk bersamaan masih bisa tercatat setelah Jastiper memulai pembelian. Syarat payout dan dana kini menjadi bagian dari UPDATE atomik, sementara trigger refund menolak status yang sudah mulai beli. Uji DB concurrent membuktikan tepat satu aksi menang; uji Bukti Beli privat, TypeScript, dan lint lulus. Migrasi `20261205230000_jastip_refund_buy_lock` hanya di development (34/34).
- Audit jalur deploy menemukan build tadinya dilakukan setelah migrasi produksi. `scripts/deploy.sh` sekarang menjalankan build lebih dulu; pemeriksaan sintaks shell dan diff lulus. Perubahan ini hanya mencegah migrasi saat build gagal, tidak membuktikan rilis Jastiper siap. Pemeriksaan nama variabel konfigurasi VPS tetap menunjukkan hanya tiga kunci DOKU umum, tanpa aktivasi Hold/Release atau gate Jastiper; tidak ada migrasi maupun deploy produksi pada checkpoint ini.
- Audit adapter release menemukan gate produksi dan verifikasi rekening semula bergantung pada kecocokan teks `DOKU_BASE_URL` dengan URL produksi resmi. Kedua guard sekarang mengikuti `NODE_ENV=production`, sehingga URL alias/sandbox pada proses produksi tidak melewatinya. Uji HTTP tiruan membuktikan tidak ada request yang keluar saat gate atau rekening tidak cocok; TypeScript dan lint terkait lulus. Aktivasi akun DOKU dan settlement bank nyata masih belum dibuktikan.
- Audit Checkout menemukan saklar gate G5 dan Hold sebelumnya cukup untuk membuat tagihan DOKU produksi meskipun refund serta pencairan nyata belum selesai. Guard kode sekarang menolak Checkout produksi sebelum membuat payment intent. Uji DB mengaktifkan kedua saklar, membuktikan penolakan tanpa intent baru, dan regresi payment intent tetap lulus. Ini adalah pengaman sementara yang harus diganti bersama integrasi refund, payout, rekonsiliasi, dan UAT; belum membuat Jastiper siap live.
- Audit sengketa menemukan replay kunci idempoten pada pembukaan dan putusan dapat mengembalikan data sebelum pemeriksaan pihak/konflik kepentingan. Guard dipindah mendahului return pada kedua jalur, termasuk retry benturan transaksi. Uji DB juga menemukan putusan `sah` sebelumnya gagal karena transisi admin yang tidak diizinkan; kini langsung memakai `sengketa → selesai`. Uji hak akses, putusan sah, TypeScript, dan lint terkait lulus.
- Audit payout setelah sengketa menemukan putusan `sah` meninggalkan status pesanan `belum` dengan payout `antri`, sehingga release terblokir permanen oleh kombinasi status yang tidak cocok. Putusan kini memulihkan `antri` bila payout lama ada; putusan `batal` menutup payout lama. Replay pengajuan payout menolak selama sengketa aktif. Uji DB untuk kedua putusan serta retry lulus; refund/payout nyata tetap belum tersedia.
- Audit balapan sengketa versus pencairan menemukan pemeriksaan status awal tidak mengunci baris pesanan. Pencairan kini mengklaim pesanan secara atomik sebelum menulis payout/ledger; sengketa memakai syarat atomik payout belum dicairkan. Uji DB menjalankan keduanya bersamaan dan membuktikan tepat satu menang dengan keadaan ledger, payout, dan sengketa konsisten. Transfer bank nyata tetap belum diuji.
- Audit balapan pengajuan payout versus sengketa menemukan UPDATE pengajuan tanpa syarat dapat mengubah `payout_status=ditahan` menjadi `antri` setelah sengketa dibuka. Pengajuan kini mensyaratkan `status=selesai, payout_status=belum` dalam UPDATE atomik sebelum membuat payout. Uji DB concurrent membuktikan pembekuan sengketa tetap berlaku, dengan atau tanpa payout yang lebih dulu dibuat.
- Audit input penawaran menemukan objek `Date` tidak sah dapat lolos perbandingan tenggat, dan kuota di atas rentang integer PostgreSQL baru gagal saat penyimpanan. Validasi domain kini menolak keduanya lebih awal. Mitra tetap memilih kuota/jadwal; batas yang ditambahkan hanya batas teknis tipe data. Uji tiga kasus negatif, TypeScript, dan lint lulus.
- Audit kuota menemukan status listing dihitung dari `kuota_terpakai` lama saat dua pembeli mengambil slot bersamaan. UPDATE kuota sudah atomik, tetapi listing bisa tetap `terbit` meski penuh. Status kini dihitung dari baris akar yang dibaca ulang setelah klaim slot. Uji DB dua pembeli/dua slot membuktikan listing `ditutup` saat penuh.

## Checkpoint adapter payout Sub-Account V2 (5 Desember 2026)

- Dokumentasi resmi DOKU dibaca: Sub-Account V2, integration guide, token B2B, dan
  tanda tangan SNAP. Arah payout berubah: **Hold & Release bukan keputusan final**;
  target adalah Sub-Account V2. Dana Checkout masuk `DOKU_MERCHANT_PENDING_IDR` dan
  bukan escrow sampai konfirmasi pembeli; split berjalan saat settlement, bukan saat
  pembayaran. Rincian: `docs/product/PAYOUT-SUBACCOUNT-V2-JASTIPER.md`.
- Adapter `lib/payment/doku-subaccount.ts` memakai empat endpoint resmi: token B2B,
  `transfer-inquiry`, `transfer-payment`, dan `transactions-status`. Autentikasi:
  RSA SHA256 untuk token, HMAC-SHA512 SNAP untuk request. Identitas, nominal, 202,
  409, timeout, dan guard produksi diuji dengan HTTP tiruan di
  `scripts/uji/jastiper/doku-subaccount.ts`.
- Bukti: `npx tsx --conditions=react-server scripts/uji/jastiper/doku-subaccount.ts`
  lulus; uji release DOKU existing lulus; `npx tsc --noEmit --incremental false`
  lulus; eslint dua file terkait lulus. Tidak ada jaringan DOKU, uang nyata, migrasi,
  atau deploy.
- **Blocker:** aktivasi Sub-Account V2/Refund Service dan private key B2B belum
  terbukti; service code 42/43 baru tersedia di produksi 7 Des 2026 16:00; split
  settlement, mutasi bank, refund, dan rekonsiliasi belum diuji. Payout uang nyata
  tetap ditutup.

## Pembaruan deploy checkpoint publik (5 Des 2026, ±17.20 WIB)

- Produksi kini menjalankan kode `d986d51` (branch `deploy/jastiper-checkpoint-20261205`,
  dokumentasi `f158e80`). `GET /jastiper` = **200** untuk tamu; `/jastiper/bayar/uji` = **404**;
  webhook/order sandbox = **503**; `/admin/jastiper` mengalihkan ke `/masuk`.
- 11 migrasi Jastip diterapkan setelah backup `kongsi-pre-jastiper-20261205-101938.dump`
  (sha256 `f5a2ecd3…cea583`); `prisma migrate status` = 34/34.
- Tidak ada pesanan, payment intent, payment event, refund request, atau payout Jastip
  di DB produksi (semua 0). Tidak ada uang nyata/refund/pencairan yang dipanggil.
- Pembayaran, refund, dan pencairan uang nyata **tetap tertutup**; gate G5 dan UAT
  DOKU/refund/payout masih menjadi blocker. Rincian: `docs/jastiper/CHECKPOINT-DEPLOY-2026-12-05.md`.
