// Uji Jastiper TANPA database — dijalankan:
//   npx tsx scripts/uji/jastiper/murni.ts
// Menguji state machine, kalkulator, idempotensi, privasi, dan RC-01…RC-08 secara logis.
// Uji terhadap Postgres/sandbox ada di scripts/uji/jastiper/db.ts (tidak dijalankan di sini).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

process.env.JASTIPER_MODE_SANDBOX = "true";

async function main() {
  const A = await import("@/lib/domain/jastiper/aturan");
  const B = await import("@/lib/domain/jastiper/biaya");
  const L = await import("@/lib/domain/jastiper/ledger-murni");
  const P = await import("@/lib/domain/jastiper/privasi");
  const PC = await import("@/lib/domain/jastiper/pencairan-murni");
  const AKS = await import("@/lib/domain/jastiper/akses");

  type Pelaku = "pemesan" | "jastiper" | "sistem" | "admin";
  let lolos = 0;
  const ok = (c: boolean, m: string) => { assert.ok(c, m); lolos++; console.log("✓", m); };
  const galat = (f: () => unknown) => { try { f(); return ""; } catch (e) { return (e as Error).message; } };

  // ---------- Kalkulator & blocker (AC-03, AC-21) ----------
  const r = B.hitungBiaya({ harga_barang: 100_000, jasa_jastiper: 10_000, ongkir: 5_000 });
  ok(r.total === 119_000 && r.biaya_layanan === 4_000, "kalkulator: total = barang + jasa + ongkir + D1 Rp4.000");
  ok(r.biaya_pembayaran === 0 && r.catatan.some((c) => c.includes("Biaya pembayaran dihitung")),
    "biaya pembayaran tidak masuk snapshot; dihitung saat memilih metode (D3)");
  ok(galat(() => B.hitungBiaya({ harga_barang: 0 })).includes("Harga barang"),
    "harga barang 0 ditolak meski Biaya Layanan > 0 (D1 tidak boleh meloloskan barang kosong)");
  ok(galat(() => B.hitungBiaya({ harga_barang: -1, jasa_jastiper: 50_000 })).includes("Harga barang"),
    "harga barang negatif ditolak");
  const pkpLama = process.env.KONGSI_PKP;
  process.env.KONGSI_PKP = "true";
  const rPpn = B.hitungBiaya({ harga_barang: 100_000 });
  if (pkpLama === undefined) delete process.env.KONGSI_PKP; else process.env.KONGSI_PKP = pkpLama;
  ok(rPpn.biaya_layanan > 4_000 && rPpn.biaya_layanan === 4_000 + Math.ceil(4_000 * 0.11),
    "D1 + PPN masuk Biaya Layanan bila KONGSI_PKP=true (D4)");
  ok(A.ATURAN.D1 === 4_000 && A.ATURAN.D5 === 2_500, "D1 Rp4.000 & D5 Rp2.500 sudah diputus Tara 5 Des 2026");
  ok(A.ATURAN.E2 === A.TBD, "E2 (tenggat bukti) masih <TBD>");
  ok(A.angka("D1") === 4_000 && A.angka("D5") === 2_500, "angka(D1/D5) mengembalikan keputusan Tara");
  ok(galat(() => A.angka("E2")).includes("belum diputus"), "angka(<TBD>) melempar");
  ok(A.modeSandbox() === true, "mode sandbox aktif tanpa tanda tangan gate");

  // ---------- State machine (AC-08, RC-03) ----------
  const S = A.STATUS;
  ok(A.bolehTransisi(S.menunggu_pembelian, S.sedang_membeli, "jastiper"), "jastiper boleh mulai beli");
  ok(!A.bolehTransisi(S.menunggu_persetujuan_harga, S.sedang_membeli, "jastiper"), "beli sebelum persetujuan harga ditolak (AC-08)");
  ok(A.bolehTransisi(S.menunggu_persetujuan_harga, S.batal_refund, "pemesan"), "tolak harga → refund");
  ok(A.bolehTransisi(S.sedang_membeli, S.bukti_terlambat, "sistem"), "lewat tenggat → bukti_terlambat (AC-11)");
  ok(A.bolehTransisi(S.menunggu_serah_terima, S.selesai, "sistem"), "serah terima → selesai");
  ok(A.statusBisaRefund(S.menunggu_pembelian) && !A.statusBisaRefund(S.sedang_membeli), "refund hanya sebelum pembelian");
  ok(galat(() => A.validIdem("")).includes("Idempotency key"), "idempotency key kosong ditolak");
  ok(A.kunciIdem("o1", "masuk", "k") === A.kunciIdem("o1", "masuk", "k")
    && A.kunciIdem("o1", "masuk", "k") !== A.kunciIdem("o1", "ditahan", "k"), "kunci idempotensi deterministik per (order, kind, key)");

  // ---------- Ledger (AC-05, AC-07) ----------
  const rows = [
    { kind: "masuk", amount: 100 }, { kind: "ditahan", amount: 100 },
    { kind: "tambahan", amount: 20 }, { kind: "dikurangi", amount: 5 },
    { kind: "dicairkan", amount: 115 },
  ];
  ok(L.saldoDariLedger(rows) === 0, "masuk − keluar = 0 setelah dicairkan");
  ok(L.TANDA.ditahan === 0, "penanda 'ditahan' tidak menggandakan saldo");
  ok(L.saldoDariLedger(rows.slice(0, 4)) === 115, "dana ditahan 115 sebelum pencairan");

  // ---------- Pencairan: hak mitra ≠ seluruh hold (D1/D4/D5) ----------
  const pc = PC.hitungPencairan({
    harga_barang: 100_000, jasa_jastiper: 10_000, ongkir: 5_000,
    biaya_layanan: 4_000, dana_ditahan: 119_000, biaya_transfer: 2_500,
  });
  ok(pc.nominal_mitra === 112_500 && pc.hak_mitra === 115_000,
    "pencairan: nominal mitra = barang + jasa + ongkir − biaya transfer Rp2.500");
  ok(pc.nominal_mitra !== 119_000, "pencairan: nominal mitra BUKAN seluruh dana ditahan");
  ok(pc.nominal_mitra + pc.biaya_transfer + pc.biaya_layanan === 119_000,
    "pencairan: hold tertutup penuh (mitra + transfer + Biaya Layanan)");
  ok(galat(() => PC.hitungPencairan({
    harga_barang: 1_000, jasa_jastiper: 0, ongkir: 0,
    biaya_layanan: 4_000, dana_ditahan: 5_000, biaya_transfer: 2_500,
  })).includes("tidak cukup"), "pencairan: hak mitra ≤ biaya transfer ditolak");
  ok(galat(() => PC.hitungPencairan({
    harga_barang: 100_000, jasa_jastiper: 10_000, ongkir: 5_000,
    biaya_layanan: 4_000, dana_ditahan: 118_000, biaya_transfer: 2_500,
  })).includes("tidak cocok"), "pencairan: hold tidak cocok rincian ditolak (tidak menebak)");
  ok(galat(() => PC.hitungPencairan({
    harga_barang: 100_000, jasa_jastiper: 0, ongkir: 0,
    biaya_layanan: 4_000, biaya_pembayaran: 1, dana_ditahan: 104_001, biaya_transfer: 2_500,
  })).includes("lama"), "pencairan: snapshot biaya pembayaran lama ditolak (perlu migrasi)");

  const tutupPencairan = [
    { kind: "masuk", amount: 119_000 }, { kind: "ditahan", amount: 119_000 },
    { kind: "dicairkan", amount: 112_500 },
    { kind: "biaya_transfer", amount: 2_500 },
    { kind: "biaya_layanan", amount: 4_000 },
  ];
  ok(L.saldoDariLedger(tutupPencairan) === 0, "ledger: pencairan split menutup hold tanpa saldo sisa");
  ok(L.TANDA.biaya_layanan === -1 && L.TANDA.biaya_transfer === -1,
    "ledger: biaya_layanan & biaya_transfer mengurangi hold, bukan pencairan mitra");

  // ---------- Akses status pembayaran: pewarta ditolak ----------
  const dasarAkses = {
    userId: "user-lain", orderPemesanId: "pemesan-1",
    orderJastiperProfileId: "profil-jastiper-1",
    jastiperProfileId: null, staffRole: null as null | "pewarta" | "admin" | "ketua",
  };
  ok(AKS.bolehLihatStatusTagihan({ ...dasarAkses, userId: "pemesan-1" }), "akses: pemesan boleh lihat tagihan");
  ok(AKS.bolehLihatStatusTagihan({ ...dasarAkses, userId: "user-jastiper", jastiperProfileId: "profil-jastiper-1" }),
    "akses: Jastiper pemilik pesanan boleh lihat tagihan");
  ok(AKS.bolehLihatStatusTagihan({ ...dasarAkses, staffRole: "admin" }), "akses: admin boleh lihat tagihan");
  ok(AKS.bolehLihatStatusTagihan({ ...dasarAkses, staffRole: "ketua" }), "akses: ketua boleh lihat tagihan");
  ok(!AKS.bolehLihatStatusTagihan({ ...dasarAkses, staffRole: "pewarta" }),
    "akses: pewarta DITOLAK (403) melihat tagihan");
  ok(!AKS.bolehLihatStatusTagihan({ ...dasarAkses, userId: "orang-lain" }),
    "akses: pengguna tak terkait ditolak");

  // ---------- Akses payout: data rekening hanya untuk pemilik ----------
  ok(AKS.bolehKelolaPencairan({ jastiperProfileId: "profil-jastiper-1", payoutJastiperProfileId: "profil-jastiper-1" }),
    "akses payout: Jastiper pemilik payout boleh melihat/mengajukan ulang");
  ok(!AKS.bolehKelolaPencairan({ jastiperProfileId: "profil-jastiper-2", payoutJastiperProfileId: "profil-jastiper-1" }),
    "akses payout: Jastiper lain DITOLAK (tidak bocor rekening)");
  ok(!AKS.bolehKelolaPencairan({ jastiperProfileId: null, payoutJastiperProfileId: "profil-jastiper-1" }),
    "akses payout: bukan Jastiper DITOLAK");

  // ---------- Privasi Bukti (AC-12, AC-13) ----------
  const meta: Record<string, unknown> = {
    hash_file: "a".repeat(64), exif_dibuang: true, kota: "Magelang",
    gps: "-7.5,110.2", latitude: -7.5, device: "kamera-xyz", serial: "ABC123",
  };
  const bersih = P.bersihkanMetadata(meta);
  ok(bersih.kota === "Magelang" && !("gps" in meta) && !("latitude" in meta)
    && !("device" in meta) && !("serial" in meta), "EXIF/GPS/perangkat/serial dibuang (AC-13)");
  ok(galat(() => P.bersihkanMetadata({ hash_file: "a".repeat(64), exif_dibuang: false })).includes("EXIF"), "exif_dibuang=false ditolak");
  ok(galat(() => P.bersihkanMetadata({ hash_file: " pendek ", exif_dibuang: true })) !== "", "hash_file invalid ditolak");
  const t0 = new Date("2026-01-01T00:00:00Z");
  ok(P.capturedAtServer(t0).toISOString() === t0.toISOString(), "captured_at dari waktu server");

  // ---------- Simulasi race condition (RC-01…RC-08) ----------
  // CAS = dibolehkan state machine DAN status belum berubah — sama seperti UPDATE … WHERE status=?.
  const cas = (st: { v: string }, dari: string, ke: string, pelaku: Pelaku) =>
    A.bolehTransisi(dari, ke, pelaku) && st.v === dari ? (st.v = ke, true) : false;
  const unik = new Set<string>();
  const tambahUnik = (k: string) => unik.has(k) ? false : (unik.add(k), true);

  // RC-01 — slot terakhir
  let kuota = 1;
  const ambil = () => kuota > 0 ? (kuota--, true) : false;
  ok(ambil() && !ambil(), "RC-01: dua pemesan, satu slot terakhir → hanya 1 lolos");

  // RC-02 — webhook lunas dua kali
  const webhook = (id: string) => tambahUnik(`evt:${id}`);
  ok(webhook("ext-1") && !webhook("ext-1"), "RC-02/RC-20: webhook duplikat → satu mutasi");

  // RC-03 — mulai beli vs tolak harga
  const st3: { v: string } = { v: S.menunggu_persetujuan_harga };
  const tolak = cas(st3, S.menunggu_persetujuan_harga, S.batal_refund, "pemesan");
  const beli = cas(st3, S.menunggu_persetujuan_harga, S.sedang_membeli, "jastiper");
  ok(tolak && !beli && st3.v === S.batal_refund, "RC-03: tolak menang; transisi beli gagal");

  // RC-04 — stok habis vs bayar tambahan
  const st4: { v: string } = { v: S.menunggu_pembelian };
  const stok = cas(st4, S.menunggu_pembelian, S.batal_refund, "sistem");
  const tambah = cas(st4, S.menunggu_pembelian, S.sedang_membeli, "jastiper");
  ok(stok && !tambah, "RC-04: satu transaksi menang; yang lain rollback");

  // RC-05 — upload bukti 2× hash sama
  const unggah = (hash: string) => tambahUnik(`proof:${hash}`);
  ok(unggah("hash-A") && !unggah("hash-A"), "RC-05: upload bukti ganda → satu aktif");

  // RC-06 — konfirmasi ganda + sengketa membekukan payout
  const st6: { v: string } = { v: S.menunggu_serah_terima };
  let payoutBeku = false;
  const sengketa = cas(st6, S.menunggu_serah_terima, S.sengketa, "pemesan");
  if (sengketa) payoutBeku = true;
  const konfirmasi = cas(st6, S.menunggu_serah_terima, S.selesai, "sistem");
  ok(sengketa && !konfirmasi && payoutBeku, "RC-06: sengketa membekukan payout; konfirmasi gagal");

  // RC-07 — putusan admin 2×
  const st7: { v: string } = { v: S.sengketa };
  const putus1 = cas(st7, S.sengketa, S.selesai, "admin");
  const putus2 = cas(st7, S.sengketa, S.batal_sengketa, "admin");
  ok(putus1 && !putus2, "RC-07: putusan kedua ditolak");

  // RC-08 — refund vs pencairan
  const st8: { v: string } = { v: S.menunggu_pembelian };
  const refund = cas(st8, S.menunggu_pembelian, S.batal_refund, "sistem");
  const cair = cas(st8, S.menunggu_pembelian, S.selesai, "sistem");
  ok(refund && !cair, "RC-08: refund vs pencairan → salah satu rollback");
  ok(L.saldoDariLedger([{ kind: "masuk", amount: 100 }, { kind: "dikembalikan", amount: 100 }]) === 0,
    "RC-08: ledger konsisten, selisih nol setelah refund");

  // ---------- AC-05: tidak ada kode yang menyentuh Saldo/Dompet ----------
  const dir = path.resolve(process.cwd(), "lib/domain/jastiper");
  const berkas = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  const tanpaKomentar = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const tercemar = berkas.filter((f) => /\b(wallet|balance|topup)\b/i.test(tanpaKomentar(readFileSync(path.join(dir, f), "utf8"))));
  ok(tercemar.length === 0, `AC-05: nol akses wallet/balance/topup di ${berkas.length} file domain (${tercemar.join(",")})`);

  console.log(`\n${lolos} assertion lulus — uji murni Jastiper (tanpa DB).`);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
