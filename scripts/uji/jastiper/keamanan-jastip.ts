// Uji regresi keamanan Jastiper — TANPA database:
//   npx tsx --conditions=react-server scripts/uji/jastiper/keamanan-jastip.ts
//
// Dua bug yang dijaga:
//   1. terimaPenawaran: kunci idempotensi milik pengguna/penawaran lain tidak boleh
//      mengembalikan pesanan (ID tidak boleh bocor).
//   2. konfirmasiSerah mode dua pihak: kode wajib sama untuk pemesan & Jastiper,
//      disimpan sebagai hash, dan tebakan dibatasi.

import assert from "node:assert/strict";
import type { JastipDb, JastipHandoverRow, JastipOrderRow } from "@/lib/domain/jastiper/db";

// Driver palsu: tidak ada koneksi, tidak membaca .env, tidak menyentuh DB nyata.
process.env.JASTIPER_MODE_SANDBOX = "true";
process.env.DATABASE_URL = "postgresql://mock:mock@127.0.0.1:5432/mock";

type Baris = Record<string, unknown>;

function cocok(row: Baris, where: Baris): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (v === null) return row[k] == null;
    return row[k] === v;
  });
}

function buatOrder(over: Partial<JastipOrderRow> = {}): JastipOrderRow {
  const now = new Date();
  return {
    id: "order-rahasia-1",
    invoice: "JT-TEST",
    offer_id: "offer-1",
    offer_version: 1,
    pemesan_id: "pemesan-A",
    jastiper_id: "profil-J",
    jenis: "open_jastip",
    status: "menunggu_serah_terima",
    total_dana: 100_000,
    dana_ditahan: 0,
    dibayar: 0,
    tambahan_dibayar: 0,
    setuju_harga_at: null,
    alasan_harga: null,
    payout_status: "belum",
    menunggu_pembelian_at: null,
    bukti_due_at: null,
    bukti_at: null,
    selesai_at: null,
    batal_alasan: null,
    idempotency_key: "idem-order",
    created_at: now,
    updated_at: now,
    ...over,
  };
}

function buatHandover(over: Partial<JastipHandoverRow> = {}): JastipHandoverRow {
  return {
    id: "handover-1",
    order_id: "order-rahasia-1",
    mode: "dua_pihak",
    kode: null,
    resi: null,
    resi_foto_key: null,
    jastiper_konfirmasi_at: null,
    pemesan_konfirmasi_at: null,
    auto_confirm_at: null,
    selesai_at: null,
    idempotency_key: "idem-handover",
    created_at: new Date(),
    ...over,
  };
}

/** DB palsu untuk serah terima: cukup untuk siapkanDuaPihak & konfirmasiSerah. */
function dbSerah(awal: { order?: JastipOrderRow; handover?: JastipHandoverRow | null }) {
  const order = awal.order ?? buatOrder();
  let handover = awal.handover ?? null;
  let urutan = 0;
  const cariProfil = (where: Baris) =>
    where.id === order.jastiper_id || where.user_id === "user-J"
      ? { id: order.jastiper_id, user_id: "user-J" }
      : null;

  const db = {
    jastipOrder: {
      async findUnique({ where }: { where: Baris }) {
        return cocok(order as unknown as Baris, where) ? { ...order } : null;
      },
      async findUniqueOrThrow({ where }: { where: Baris }) {
        if (!cocok(order as unknown as Baris, where)) throw new Error("Pesanan tidak ditemukan.");
        return { ...order };
      },
      async updateMany({ where, data }: { where: Baris; data: Baris }) {
        if (!cocok(order as unknown as Baris, where)) return { count: 0 };
        Object.assign(order, data);
        return { count: 1 };
      },
    },
    jastiperProfile: {
      async findUnique({ where }: { where: Baris }) {
        return cariProfil(where);
      },
      async findUniqueOrThrow({ where }: { where: Baris }) {
        const r = cariProfil(where);
        if (!r) throw new Error("Profil tidak ditemukan.");
        return r;
      },
    },
    jastipHandover: {
      async findUnique({ where }: { where: Baris }) {
        return handover && cocok(handover as unknown as Baris, where) ? { ...handover } : null;
      },
      async findUniqueOrThrow({ where }: { where: Baris }) {
        if (!handover || !cocok(handover as unknown as Baris, where)) {
          throw new Error("Serah terima tidak ditemukan.");
        }
        return { ...handover };
      },
      async updateMany({ where, data }: { where: Baris; data: Baris }) {
        if (!handover || !cocok(handover as unknown as Baris, where)) return { count: 0 };
        Object.assign(handover, data);
        return { count: 1 };
      },
      async update({ where, data }: { where: Baris; data: Baris }) {
        if (!handover || !cocok(handover as unknown as Baris, where)) {
          throw new Error("Serah terima tidak ditemukan.");
        }
        Object.assign(handover, data);
        return { ...handover };
      },
      async create({ data }: { data: Baris }) {
        urutan += 1;
        handover = {
          id: `handover-baru-${urutan}`,
          order_id: String(data.order_id),
          mode: String(data.mode),
          kode: (data.kode as string | null) ?? null,
          resi: (data.resi as string | null) ?? null,
          resi_foto_key: (data.resi_foto_key as string | null) ?? null,
          jastiper_konfirmasi_at: null,
          pemesan_konfirmasi_at: null,
          auto_confirm_at: null,
          selesai_at: null,
          idempotency_key: String(data.idempotency_key),
          created_at: new Date(),
        };
        return { ...handover };
      },
    },
    notification: {
      async create() { return { id: "notif" }; },
    },
    async $transaction(fn: (tx: JastipDb) => Promise<unknown>) {
      return fn(db as unknown as JastipDb);
    },
  };

  return { db: db as unknown as JastipDb, order, handover: () => handover };
}

/** DB palsu untuk terimaPenawaran: lookup idempotensi + transaksi yang bisa dipaksa gagal. */
function dbPenawaran(opsi: { pertama: JastipOrderRow | null; kedua?: JastipOrderRow | null; gagal?: boolean; akunSendiri?: boolean }) {
  let lookup = 0;
  const db = {
    jastipOrder: {
      async findUnique({ where }: { where: Baris }) {
        if (!("idempotency_key" in where)) return null;
        lookup += 1;
        return lookup === 1 ? opsi.pertama : (opsi.kedua ?? null);
      },
      async count() { return 0; },
      async create() { throw new Error("create tidak diharapkan pada uji ini."); },
    },
    jastipOffer: {
      async findUnique() {
        if (opsi.akunSendiri) return { id: "offer-1", status: "terbit", jastiper_id: "profil-J" };
        throw new Error("transaksi tidak diharapkan pada uji ini.");
      },
    },
    jastiperProfile: {
      async findUnique() { return { id: "profil-J", user_id: "pemesan-A" }; },
    },
    notification: { async create() { return { id: "notif" }; } },
    async $transaction(fn: (tx: JastipDb) => Promise<unknown>) {
      if (opsi.gagal) throw new Error("unique conflict (simulasi balapan).");
      return fn(db as unknown as JastipDb);
    },
  };
  return db as unknown as JastipDb;
}

async function main() {
  const P = await import("@/lib/domain/jastiper/penawaran");
  const S = await import("@/lib/domain/jastiper/serah");
  const K = await import("@/lib/domain/jastiper/kode-serah");

  let lolos = 0;
  const ok = (c: boolean, m: string) => { assert.ok(c, m); lolos++; console.log("✓", m); };
  const galatAsync = async (f: () => Promise<unknown>) => {
    try { await f(); return ""; } catch (e) { return (e as Error).message; }
  };
  const galat = (f: () => unknown) => {
    try { f(); return ""; } catch (e) { return (e as Error).message; }
  };

  // ------------------------------------------------------------------
  // Bug 1 — idempotency_key tidak boleh membuka pesanan pihak lain
  // ------------------------------------------------------------------
  const milikA = buatOrder({ pemesan_id: "pemesan-A", offer_id: "offer-1", idempotency_key: "idem-1" });

  const m1 = await galatAsync(() => P.terimaPenawaran(
    "pemesan-B", "offer-1", "idem-1", dbPenawaran({ pertama: milikA }),
  ));
  ok(m1.includes("tidak cocok") && !m1.includes("order-rahasia-1"),
    "idem milik pemesan lain ditolak tanpa membocorkan ID pesanan");

  const m2 = await galatAsync(() => P.terimaPenawaran(
    "pemesan-A", "offer-2", "idem-1", dbPenawaran({ pertama: milikA }),
  ));
  ok(m2.includes("tidak cocok") && !m2.includes("order-rahasia-1"),
    "idem dengan penawaran berbeda ditolak tanpa membocorkan ID");

  const r3 = await P.terimaPenawaran(
    "pemesan-A", "offer-1", "idem-1", dbPenawaran({ pertama: milikA }),
  );
  ok(r3.baru === false && r3.order.id === "order-rahasia-1",
    "retry sah pemilik + penawaran sama tetap idempoten");

  const milikARace = buatOrder({ pemesan_id: "pemesan-A", offer_id: "offer-1", idempotency_key: "idem-race" });
  const m4 = await galatAsync(() => P.terimaPenawaran(
    "pemesan-B", "offer-1", "idem-race",
    dbPenawaran({ pertama: null, gagal: true, kedua: milikARace }),
  ));
  ok(m4.includes("tidak cocok") && !m4.includes("order-rahasia-1"),
    "cabang catch saat balapan juga menolak idem milik pemesan lain");

  const r5 = await P.terimaPenawaran(
    "pemesan-A", "offer-1", "idem-race",
    dbPenawaran({ pertama: null, gagal: true, kedua: milikARace }),
  );
  ok(r5.baru === false && r5.order.id === "order-rahasia-1",
    "cabang catch tetap idempoten untuk pemilik + penawaran yang sama");

  const m6 = await galatAsync(() => P.terimaPenawaran(
    "pemesan-A", "offer-1", "idem-sendiri", dbPenawaran({ pertama: null, akunSendiri: true }),
  ));
  ok(m6.includes("penawarannya sendiri"), "akun Jastiper tidak dapat membeli penawarannya sendiri");

  // ------------------------------------------------------------------
  // Bug 2 — hash kode & aturan kode baru
  // ------------------------------------------------------------------
  const hash = K.hashKodeSerah("SERAH1");
  ok(hash.startsWith("scrypt$") && !hash.includes("SERAH1"),
    "kode baru disimpan sebagai hash, bukan plaintext");
  ok(K.cocokKodeHash("SERAH1", hash) && !K.cocokKodeHash("SALAH2", hash),
    "verifikasi hash hanya cocok untuk kode yang benar");
  ok(galat(() => K.validasiKodeSerahBaru("1234")).includes("6–32"),
    "kode 4 karakter ditolak saat menyiapkan");
  ok(galat(() => K.validasiKodeSerahBaru("123456")).includes("huruf"),
    "kode tanpa huruf ditolak saat menyiapkan");

  // ------------------------------------------------------------------
  // Bug 2 — handshake dua pihak
  // ------------------------------------------------------------------
  K.resetPercobaanKodeSerah();
  const f1 = dbSerah({});
  const siap = await S.siapkanDuaPihak("order-rahasia-1", "user-J", "serah1", "idem-siap", f1.db);
  ok(!!siap.kode?.startsWith("scrypt$") && !siap.kode?.includes("SERAH1"),
    "siapkanDuaPihak menyimpan hash, bukan kode asli");

  const mKodePemesan = await galatAsync(() => S.konfirmasiSerah(
    "order-rahasia-1", "pemesan-A", "SALAH2", "idem-k1", f1.db,
  ));
  ok(mKodePemesan.includes("tidak cocok") && f1.handover()?.pemesan_konfirmasi_at === null,
    "kode salah dari pemesan ditolak dan tidak mencatat konfirmasi");

  const rPemesan = await S.konfirmasiSerah(
    "order-rahasia-1", "pemesan-A", "SERAH1", "idem-k2", f1.db,
  );
  ok(rPemesan === "diterima" && !!f1.handover()?.pemesan_konfirmasi_at,
    "pemesan dengan kode benar mencatat konfirmasi pertama");

  const mKodeJastiper = await galatAsync(() => S.konfirmasiSerah(
    "order-rahasia-1", "user-J", "SALAH2", "idem-k3", f1.db,
  ));
  ok(mKodeJastiper.includes("tidak cocok") && f1.handover()?.jastiper_konfirmasi_at === null,
    "Jastiper dengan kode salah juga ditolak");

  const rJastiper = await S.konfirmasiSerah(
    "order-rahasia-1", "user-J", "SERAH1", "idem-k4", f1.db,
  );
  ok(rJastiper === "selesai" && f1.order.status === "selesai",
    "pemesan + Jastiper dengan kode sama menyelesaikan pesanan");

  // Jastiper sendirian tidak boleh menyelesaikan walau tahu kodenya.
  K.resetPercobaanKodeSerah();
  const f2 = dbSerah({ handover: buatHandover({ kode: K.hashKodeSerah("SERAH1") }) });
  const rSendiri = await S.konfirmasiSerah(
    "order-rahasia-1", "user-J", "SERAH1", "idem-j1", f2.db,
  );
  ok(rSendiri === "diterima" && f2.order.status === "menunggu_serah_terima",
    "Jastiper tidak bisa menyelesaikan serah terima sendirian");

  // Data lama plaintext tetap bisa dikonfirmasi lalu langsung di-upgrade.
  K.resetPercobaanKodeSerah();
  const f3 = dbSerah({ handover: buatHandover({ kode: "LAMA12" }) });
  const rLama = await S.konfirmasiSerah(
    "order-rahasia-1", "pemesan-A", "lama12", "idem-l1", f3.db,
  );
  ok(rLama === "diterima" && !!f3.handover()?.kode?.startsWith("scrypt$")
    && !f3.handover()?.kode?.includes("LAMA12"),
    "kode plaintext lama di-upgrade menjadi hash setelah cocok");

  // Batas tebakan: 5 salah → kunci sementara, kode benar pun ditolak.
  K.resetPercobaanKodeSerah();
  const f4 = dbSerah({ handover: buatHandover({ kode: K.hashKodeSerah("KODE12") }) });
  for (let i = 1; i <= K.BATAS_SALAH_KODE; i++) {
    await galatAsync(() => S.konfirmasiSerah(
      "order-rahasia-1", "pemesan-A", `SALAH${i}`, `idem-x${i}`, f4.db,
    ));
  }
  const mKunci = await galatAsync(() => S.konfirmasiSerah(
    "order-rahasia-1", "pemesan-A", "KODE12", "idem-benar", f4.db,
  ));
  ok(mKunci.includes("Terlalu banyak") && f4.handover()?.pemesan_konfirmasi_at === null,
    "setelah 5 salah, kode benar pun ditolak selama kunci aktif");
  K.resetPercobaanKodeSerah();

  console.log(`\n${lolos} assertion lulus — uji keamanan Jastiper (tanpa DB).`);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
