import "server-only";
import { randomUUID } from "node:crypto";
import { STATUS, angka, gateDitandatangani, modeSandbox, pastikanAlurKeluarUangNyataSiap, pastikanDriverJastipNyata, validIdem } from "./aturan";
import {
  jdb,
  type JastipOfferRow,
  type JastipOrderRow,
  type JastipPaymentIntentRow,
} from "./db";
import { catatEventBayar } from "./pembayaran";
import {
  invoiceIntent,
  pilihMetodeIntent,
  rincianIntent,
  type JenisIntentJastip,
} from "./payment-intent";
import { doku, type DokuDriver } from "@/lib/payment/doku";

// Tagihan Jastiper BERBASIS DB (bukan engine in-memory).
// - Invoice BEKU per (pesanan, tahap, versi penawaran): pokok = jastip_orders.invoice,
//   tambahan = <invoice>-T<offer_version> (T2, T3, …).
// - Nominal SELALU dihitung server dari snapshot penawaran; klien tidak mengirim nominal.
// - Metode & nominal dibekukan di jastip_payment_intents (dijaga trigger DB).
// - Bruto = neto Dana Jastip + biaya DOKU; hanya neto yang masuk ledger & ditahan.
// - Pembayaran nyata diblokir selama gate G5 belum ditandatangani.

export type JenisTagihanJastipDb = JenisIntentJastip;

/** Invoice intent: pokok apa adanya, tambahan memakai versi penawaran (T2/T3). */
export function invoiceTagihan(
  order: Pick<JastipOrderRow, "invoice" | "offer_version">,
  jenis: JenisTagihanJastipDb,
): string {
  return invoiceIntent(order.invoice, jenis, order.offer_version);
}

/** Kenali invoice Jastiper; null bila bukan milik Jastiper. Mendukung -T (lama) dan -T<versi>. */
export function uraiInvoice(
  invoice: string,
): { invoicePokok: string; jenis: JenisTagihanJastipDb; offerVersion?: number } | null {
  const v = String(invoice ?? "").trim();
  if (!v.startsWith("JT-")) return null;
  const dasar = v.replace(/-A[1-9]\d*$/, "");
  const versi = /-T(\d+)$/.exec(dasar);
  if (versi) {
    return {
      invoicePokok: dasar.slice(0, -versi[0].length),
      jenis: "tambahan",
      offerVersion: Number(versi[1]),
    };
  }
  if (dasar.endsWith("-T")) return { invoicePokok: dasar.slice(0, -2), jenis: "tambahan" };
  return { invoicePokok: dasar, jenis: "pokok" };
}

/** Nominal tagihan dihitung dari snapshot; tidak pernah dari input klien. */
export function nominalTagihan(
  order: JastipOrderRow,
  offer: JastipOfferRow,
  jenis: JenisTagihanJastipDb,
): number {
  if (jenis === "pokok") return offer.total;
  const selisih = offer.total - order.total_dana;
  if (selisih <= 0) throw new Error("Tidak ada tambahan yang perlu dibayar.");
  return selisih;
}

export type TagihanDibuat = {
  intentId: string;
  invoice: string;
  jenis: JenisTagihanJastipDb;
  /** Nominal Dana Jastip (yang masuk ledger & ditahan). */
  neto: number;
  biayaDoku: number;
  /** Total yang dibayar pembeli ke DOKU = neto + biayaDoku. */
  bruto: number;
  /** Alias neto untuk kompatibilitas pemanggil lama. */
  amount: number;
  metode: string;
  url: string;
  expiresAt: Date;
  driver: DokuDriver["nama"];
  status: string;
};

async function bacaIntent(a: {
  order_id: string;
  jenis: JenisTagihanJastipDb;
  offer_version: number;
}): Promise<JastipPaymentIntentRow | null> {
  return jdb.jastipPaymentIntent.findFirst({
    where: { order_id: a.order_id, jenis: a.jenis, offer_version: a.offer_version },
    orderBy: { attempt: "desc" },
  });
}

function cocokBeku(
  intent: JastipPaymentIntentRow,
  a: { invoice: string; neto: number; biaya: number; bruto: number; metode: string },
): boolean {
  return (
    intent.invoice === a.invoice &&
    intent.neto_dana === a.neto &&
    intent.biaya_doku === a.biaya &&
    intent.bruto === a.bruto &&
    intent.metode === a.metode
  );
}

/** Satu pembuat checkout per attempt; pemanggil lain memakai URL yang sudah tersimpan. */
async function pakaiIntent(a: {
  order: JastipOrderRow;
  jenis: JenisTagihanJastipDb;
  neto: number;
  biaya: number;
  bruto: number;
  metode: string;
  expiresAt: Date;
  providerRequestId: string | null;
}): Promise<{ intent: JastipPaymentIntentRow; baru: boolean }> {
  const kunci = { order_id: a.order.id, jenis: a.jenis, offer_version: a.order.offer_version };
  for (let ulang = 0; ulang < 3; ulang++) {
    const terakhir = await bacaIntent(kunci);
    if (terakhir?.status === "lunas") throw new Error("Tagihan sudah lunas.");
    if (terakhir?.status === "menyiapkan") throw new Error("Tagihan sedang disiapkan. Coba lagi sebentar.");
    if (terakhir?.status === "menunggu") {
      if (!cocokBeku(terakhir, {
        invoice: terakhir.invoice, neto: a.neto, biaya: a.biaya, bruto: a.bruto, metode: a.metode,
      })) throw new Error("Metode atau nominal tagihan yang menunggu sudah dibekukan.");
      if (!terakhir.checkout_url) throw new Error("Tagihan sedang disiapkan. Coba lagi sebentar.");
      return { intent: terakhir, baru: false };
    }

    const attempt = (terakhir?.attempt ?? 0) + 1;
    const invoice = invoiceIntent(a.order.invoice, a.jenis, a.order.offer_version, attempt);
    try {
      const intent = await jdb.jastipPaymentIntent.create({
        data: {
          invoice, order_id: a.order.id, jenis: a.jenis, offer_version: a.order.offer_version,
          attempt, metode: a.metode, neto_dana: a.neto, biaya_doku: a.biaya, bruto: a.bruto,
          status: "menyiapkan", expires_at: a.expiresAt,
          provider_request_id: a.providerRequestId,
        },
      });
      return { intent, baru: true };
    } catch (e) {
      const pemenang = await bacaIntent(kunci);
      if (!pemenang || pemenang.attempt < attempt) throw e;
    }
  }
  throw new Error("Tagihan sedang disiapkan. Coba lagi sebentar.");
}

/**
 * Buat checkout DOKU untuk satu pesanan Jastip. Wajib pemesan pesanan itu.
 * Memakai `lib/payment/doku.ts`; tidak menyentuh engine in-memory.
 */
export async function buatTagihanJastip(a: {
  orderId: string;
  jenis: JenisTagihanJastipDb;
  pemesanUserId: string;
  metode?: string;
}): Promise<TagihanDibuat> {
  const jenis: JenisTagihanJastipDb = a.jenis === "tambahan" ? "tambahan" : "pokok";
  const order = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: a.orderId } });
  if (order.pemesan_id !== a.pemesanUserId) throw new Error("Hanya pemesan yang bisa membayar tagihan ini.");
  if (order.payout_status === "ditahan") throw new Error("Pesanan sedang ditinjau untuk pengembalian dana.");
  const offer = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: order.offer_id } });

  if (jenis === "pokok" && order.status !== STATUS.menunggu_pembayaran) {
    throw new Error("Pesanan tidak menunggu pembayaran Dana Jastip.");
  }
  if (jenis === "tambahan" && order.status !== STATUS.menunggu_persetujuan_harga) {
    throw new Error("Tidak ada pembayaran tambahan yang menunggu.");
  }

  const neto = nominalTagihan(order, offer, jenis);
  const sekarang = new Date();

  // Metode beku: bila intent sudah ada, pakai metode tersimpan. Permintaan metode lain ditolak
  // (bukan membuat tagihan kedua dengan nominal berbeda).
  const beku = await bacaIntent({
    order_id: order.id,
    jenis,
    offer_version: order.offer_version,
  });
  const diminta = String(a.metode ?? "").trim();
  if (beku && (beku.status === "menunggu" || beku.status === "menyiapkan") && diminta && diminta !== beku.metode) {
    throw new Error(`Metode tagihan ini sudah dibekukan sebagai ${beku.metode}.`);
  }
  const metode = beku && (beku.status === "menunggu" || beku.status === "menyiapkan")
    ? beku.metode : pilihMetodeIntent(diminta || null).kode;
  const rincian = rincianIntent({ neto, metode });

  const driver = doku();
  if (!driver) throw new Error("DOKU belum dikonfigurasi (DOKU_CLIENT_ID/DOKU_SECRET_KEY).");
  pastikanDriverJastipNyata(driver.nama);
  if (driver.nama === "doku") pastikanAlurKeluarUangNyataSiap();
  // Uang nyata hanya setelah gate G5 ditandatangani Tara. Driver tiruan tetap boleh untuk uji.
  if (driver.nama === "doku" && !gateDitandatangani()) {
    throw new Error("Gate produksi Jastiper belum ditandatangani; pembayaran nyata diblokir.");
  }
  if (driver.nama === "doku" && process.env.JASTIPER_DOKU_HOLD_ACTIVE !== "true") {
    throw new Error("Hold & Release Settlement Jastiper belum dikonfirmasi aktif pada akun DOKU.");
  }

  const user = await jdb.user.findUniqueOrThrow({ where: { id: a.pemesanUserId } });
  const dueMinutes = modeSandbox() ? 30 : angka("E1");
  const perkiraanKedaluwarsa = new Date(sekarang.getTime() + dueMinutes * 60_000);

  const { intent, baru } = await pakaiIntent({
    order,
    jenis,
    neto: rincian.neto_dana,
    biaya: rincian.biaya_doku,
    bruto: rincian.bruto,
    metode,
    expiresAt: perkiraanKedaluwarsa,
    providerRequestId: driver.nama === "doku" ? randomUUID() : null,
  });

  if (!baru && intent.checkout_url) {
    return {
      intentId: intent.id, invoice: intent.invoice, jenis, neto: intent.neto_dana,
      biayaDoku: intent.biaya_doku, bruto: intent.bruto, amount: intent.neto_dana,
      metode: intent.metode, url: intent.checkout_url, expiresAt: intent.expires_at,
      driver: driver.nama, status: intent.status,
    };
  }

  let hasil: { url: string; expiresAt: Date; requestId?: string };
  try {
    const lineItems = [
      {
        name: jenis === "pokok" ? `Dana Jastip ${order.invoice}` : `Tambahan Dana Jastip ${order.invoice}`,
        price: rincian.neto_dana,
        quantity: 1,
      },
      ...(rincian.biaya_doku > 0
        ? [{ name: "Biaya pembayaran DOKU", price: rincian.biaya_doku, quantity: 1 }]
        : []),
    ];
    hasil = await driver.buatCheckout({
      invoice: intent.invoice,
      amount: rincian.bruto,
      itemName: jenis === "pokok" ? `Dana Jastip ${order.invoice}` : `Tambahan Dana Jastip ${order.invoice}`,
      customer: {
        id: user.id,
        name: user.name?.trim() || "Pemesan",
        email: user.email,
      },
      callbackUrl: `${process.env.APP_URL ?? "http://localhost:3020"}/jastiper/${order.id}`,
      dueMinutes,
      metode: intent.metode,
      requestId: intent.provider_request_id ?? undefined,
      holdSettlement: true,
      lineItems,
    });
  } catch (e) {
    // Panggilan asli mungkin berhasil di DOKU meski respons hilang. Simpan status
    // menyiapkan + Request-Id agar tidak membuat invoice kedua sebelum rekonsiliasi.
    if (driver.nama === "tiruan") {
      await jdb.jastipPaymentIntent.updateMany({
        where: { id: intent.id, status: "menyiapkan" }, data: { status: "batal" },
      });
    }
    throw e;
  }

  const tersimpan = await jdb.jastipPaymentIntent.updateMany({
    where: { id: intent.id, status: "menyiapkan" },
    data: { status: "menunggu", checkout_url: hasil.url, expires_at: hasil.expiresAt },
  });
  if (tersimpan.count !== 1) throw new Error("Status tagihan berubah sebelum checkout siap.");

  return {
    intentId: intent.id,
    invoice: intent.invoice,
    jenis,
    neto: rincian.neto_dana,
    biayaDoku: rincian.biaya_doku,
    bruto: rincian.bruto,
    amount: rincian.neto_dana,
    metode: intent.metode,
    url: hasil.url,
    expiresAt: hasil.expiresAt,
    driver: driver.nama,
    status: "menunggu",
  };
}

export type HasilNotifikasiJastip = "lunas" | "sudah" | "ditolak" | "gagal" | "tidak_dikenal";

async function catatGagalIntent(a: {
  intent: JastipPaymentIntentRow;
  status: "FAILED" | "EXPIRED";
  externalId: string;
  amount: number;
  channel?: string | null;
  payload?: Record<string, unknown> | null;
}): Promise<HasilNotifikasiJastip> {
  const ada = await jdb.jastipPaymentEvent.findUnique({ where: { external_id: a.externalId } });
  if (ada) return "sudah";

  try {
    return await jdb.$transaction(async (tx) => {
      const duplikat = await tx.jastipPaymentEvent.findUnique({ where: { external_id: a.externalId } });
      if (duplikat) return "sudah";

      const terkini = await tx.jastipPaymentIntent.findUnique({ where: { id: a.intent.id } });
      if (!terkini) return "tidak_dikenal";
      if (terkini.status === "lunas") return "sudah";

      // Gagal/kedaluwarsa dari penyedia hanya boleh menutup attempt yang
      // nominalnya cocok. Nilai 0/absen tidak membuktikan identitas tagihan.
      const nominalCocok = a.amount === terkini.bruto;
      if (nominalCocok) {
        await tx.jastipPaymentIntent.updateMany({
          where: { id: terkini.id, status: { in: ["menyiapkan", "menunggu"] } },
          data: { status: a.status === "EXPIRED" ? "kedaluwarsa" : "batal" },
        });
      }

      await tx.jastipPaymentEvent.create({
        data: {
          external_id: a.externalId,
          order_id: terkini.order_id,
          invoice: terkini.invoice,
          amount: a.amount,
          tujuan: terkini.jenis === "tambahan" ? "tambahan" : "dana",
          status: "ditolak",
          payload: {
            ...(a.payload ?? {}),
            status: a.status,
            channel: a.channel ?? null,
            nominalCocok,
          },
        },
      });
      return "gagal";
    });
  } catch (e) {
    const sudah = await jdb.jastipPaymentEvent.findUnique({ where: { external_id: a.externalId } });
    if (sudah) return "sudah";
    throw e;
  }
}

/**
 * Proses notifikasi DOKU yang SUDAH lolos verifikasi tanda tangan.
 * Wajib cocok dengan intent: invoice, bruto, dan status intent "menunggu".
 * Idempotensi memakai external_id unik; replay tidak mengkredit ulang.
 */
export async function prosesNotifikasiJastip(a: {
  invoice: string;
  amount: number;
  status: string;
  externalId: string;
  originalRequestId?: string | null;
  channel?: string | null;
  payload?: Record<string, unknown> | null;
}): Promise<HasilNotifikasiJastip> {
  const urai = uraiInvoice(a.invoice);
  if (!urai) return "tidak_dikenal";
  const intent = await jdb.jastipPaymentIntent.findUnique({ where: { invoice: a.invoice } });
  if (!intent) return "tidak_dikenal";

  const status = String(a.status ?? "").toUpperCase();
  const externalId = validIdem(a.externalId);
  const tujuan = intent.jenis === "tambahan" ? "tambahan" : "dana";
  const jumlah = Number(a.amount);
  // Kolom amount di PostgreSQL adalah INTEGER (signed 32-bit). Callback yang
  // nominalnya di luar rentang tetap dapat diaudit sebagai 0, tanpa membuat 500.
  const amountValid = Number.isInteger(jumlah) && jumlah >= 0 && jumlah <= 2_147_483_647;
  const amount = amountValid ? jumlah : 0;

  // Checkout DOKU nyata memiliki Request-Id tetap pada intent. Header Request-Id
  // notifikasi adalah ID pesan baru; identitas transaksi asal ada di body.
  // Jangan mengkredit atau membatalkan invoice bila ID transaksi asal berbeda.
  const asalSalah = Boolean(intent.provider_request_id && a.originalRequestId !== intent.provider_request_id);
  const nominalRusak = !amountValid && (status === "SUCCESS" || status === "FAILED" || status === "EXPIRED");
  if (asalSalah || nominalRusak) {
    try {
      await jdb.jastipPaymentEvent.create({
        data: {
        external_id: externalId, order_id: intent.order_id, invoice: intent.invoice,
        amount, tujuan, status: "ditolak",
        payload: {
          alasan: asalSalah ? "original_request_id tidak cocok" : "nominal callback di luar rentang",
          status_provider: status,
          original_request_id_ada: Boolean(a.originalRequestId),
        },
        },
      });
    } catch (e) {
      // Request-Id callback yang sama boleh diulang DOKU; audit cukup sekali.
      if (!await jdb.jastipPaymentEvent.findUnique({ where: { external_id: externalId } })) throw e;
    }
    return "ditolak";
  }

  if (status === "SUCCESS") {
    const order = await jdb.jastipOrder.findUnique({ where: { id: intent.order_id } });
    if (!order) return "tidak_dikenal";
    try {
      return await catatEventBayar({
        external_id: externalId,
        order_id: order.id,
        invoice: intent.invoice,
        amount,
        tujuan,
        idem: order.idempotency_key,
        payload: a.payload ?? null,
      });
    } catch (e) {
      // Notifikasi lunas yang tidak cocok tahap/versi/intent = ditolak, bukan 500.
      const pesan = e instanceof Error ? e.message : "";
      if (
        /tidak menunggu|Tidak ada pembayaran tambahan|Idempotency key|tidak cocok|tidak ditemukan|sudah lunas|status intent|Tujuan pembayaran|Versi penawaran/i.test(
          pesan,
        )
      ) {
        return "ditolak";
      }
      throw e;
    }
  }

  if (status === "FAILED" || status === "EXPIRED") {
    return catatGagalIntent({
      intent,
      status,
      externalId,
      amount,
      channel: a.channel ?? null,
      payload: a.payload ?? null,
    });
  }

  return "sudah"; // PENDING / status lain: tidak mengubah dana
}

/** Rekonsiliasi intent yang respons Checkout-nya hilang. Hanya dipanggil action admin. */
export async function rekonsiliasiIntentMenyiapkan(intentId: string): Promise<"lunas" | "gagal" | "tertahan" | "sudah"> {
  const intent = await jdb.jastipPaymentIntent.findUniqueOrThrow({ where: { id: intentId } });
  if (intent.status === "lunas") return "sudah";
  if (intent.status !== "menyiapkan") throw new Error("Hanya invoice yang tertahan saat Checkout dapat direkonsiliasi di sini.");
  if (!intent.provider_request_id) throw new Error("Request-Id DOKU tidak tersedia untuk rekonsiliasi.");
  const driver = doku();
  if (!driver || driver.nama !== "doku") throw new Error("DOKU asli harus aktif untuk rekonsiliasi invoice tertahan.");
  const hasil = await driver.cekStatus(intent.invoice);
  if (hasil.status === "PENDING" || hasil.status === "UNKNOWN") return "tertahan";
  if (hasil.invoice !== intent.invoice || hasil.originalRequestId !== intent.provider_request_id) {
    throw new Error("Identitas invoice atau Request-Id asal status DOKU tidak cocok; perlu pemeriksaan manual.");
  }
  if (hasil.amount !== intent.bruto) {
    throw new Error("Nominal status DOKU tidak cocok dengan tagihan beku; perlu pemeriksaan manual.");
  }
  if (hasil.status === "SUCCESS") {
    const tercatat = await prosesNotifikasiJastip({
      invoice: intent.invoice, amount: hasil.amount, status: "SUCCESS",
      externalId: `status:${intent.invoice}:SUCCESS`, channel: hasil.channel,
      originalRequestId: intent.provider_request_id,
      payload: { sumber: "cek_status_doku", request_id: intent.provider_request_id },
    });
    if (tercatat !== "lunas" && tercatat !== "sudah") throw new Error("Status DOKU lunas tetapi ledger belum cocok; perlu pemeriksaan manual.");
    return "lunas";
  }
  const tercatat = await prosesNotifikasiJastip({
    invoice: intent.invoice, amount: hasil.amount ?? 0, status: hasil.status,
    externalId: `status:${intent.invoice}:${hasil.status}`, channel: hasil.channel,
    originalRequestId: intent.provider_request_id,
    payload: { sumber: "cek_status_doku", request_id: intent.provider_request_id },
  });
  if (tercatat !== "gagal" && tercatat !== "sudah") throw new Error("Status gagal DOKU belum dapat dicatat.");
  return "gagal";
}
