import "server-only";
import { STATUS, TUJUAN_BAYAR, modeSandbox, validIdem, type TujuanBayar } from "./aturan";
import { jdb, kabarJastip, type JastipDb, type JastipOrderRow } from "./db";
import { terimaDana, terimaTambahan } from "./dana";
import { ambilOrder, transisi } from "./state";

// Pembayaran uang (sandbox / DOKU produksi setelah gate). Webhook duplikat → satu mutasi (AC-20).
// Tidak pernah menyentuh Saldo / Dompet / Isi Saldo.
//
// Dua jalur:
// - Intent: `invoice` diisi. Wajib cocok dengan jastip_payment_intents (invoice, bruto, status),
//   lalu HANYA neto_dana yang masuk ledger & ditahan. Bruto (termasuk biaya DOKU) tidak dikredit.
// - Legacy sandbox: tanpa `invoice`, dipakai webhook uji lama. Nominal = snapshot penawaran.

export type HasilBayar = "lunas" | "sudah" | "ditolak";

type EventArgs = {
  external_id: string;
  order_id: string;
  invoice?: string;
  amount: number;
  tujuan: TujuanBayar;
  idem: string;
  payload?: Record<string, unknown> | null;
};

async function catatPenolakan(
  tx: JastipDb,
  external: string,
  order: JastipOrderRow,
  invoice: string,
  a: EventArgs,
  alasan: string,
  tambahan: Record<string, unknown> = {},
): Promise<HasilBayar> {
  await tx.jastipPaymentEvent.create({
    data: {
      external_id: external,
      order_id: order.id,
      invoice,
      amount: Number.isInteger(a.amount) ? a.amount : 0,
      tujuan: a.tujuan,
      status: "ditolak",
      payload: { ...(a.payload ?? {}), alasan, ...tambahan },
    },
  });
  return "ditolak";
}

/** Jalur payment intent: validasi beku lalu kredit neto saja. */
async function bayarIntent(
  tx: JastipDb,
  order: JastipOrderRow,
  a: EventArgs,
  external: string,
): Promise<HasilBayar> {
  const invoice = String(a.invoice ?? "");
  const intent = await tx.jastipPaymentIntent.findUnique({ where: { invoice } });
  if (!intent) return catatPenolakan(tx, external, order, invoice, a, "intent tidak ditemukan");
  if (intent.order_id !== order.id) {
    return catatPenolakan(tx, external, order, invoice, a, "intent bukan milik pesanan");
  }

  const tujuanIntent = intent.jenis === "tambahan" ? TUJUAN_BAYAR.tambahan : TUJUAN_BAYAR.dana;
  if (a.tujuan !== tujuanIntent) throw new Error("Tujuan pembayaran tidak cocok dengan intent.");

  if (intent.status === "lunas") return "sudah";
  if (intent.status !== "menunggu" && intent.status !== "menyiapkan") {
    return catatPenolakan(tx, external, order, invoice, a, `status intent ${intent.status}`);
  }

  if (!Number.isInteger(a.amount) || a.amount <= 0 || a.amount !== intent.bruto) {
    return catatPenolakan(tx, external, order, invoice, a, "bruto tidak cocok", {
      bruto_intent: intent.bruto,
    });
  }

  if (intent.offer_version !== order.offer_version) {
    return catatPenolakan(tx, external, order, invoice, a, "versi penawaran tidak cocok", {
      versi_intent: intent.offer_version,
      versi_pesanan: order.offer_version,
    });
  }

  const offer = await tx.jastipOffer.findUniqueOrThrow({ where: { id: order.offer_id } });
  const netoHarap = a.tujuan === TUJUAN_BAYAR.dana
    ? offer.total
    : offer.total - order.total_dana;
  if (!Number.isInteger(netoHarap) || netoHarap <= 0 || intent.neto_dana !== netoHarap) {
    return catatPenolakan(tx, external, order, invoice, a, "neto tidak cocok", {
      neto_intent: intent.neto_dana,
      neto_harap: netoHarap,
    });
  }
  if (a.tujuan === TUJUAN_BAYAR.tambahan && order.dana_ditahan + intent.neto_dana !== offer.total) {
    return catatPenolakan(tx, external, order, invoice, a, "dana ditahan tidak cocok harga baru", {
      dana_ditahan: order.dana_ditahan,
      neto_intent: intent.neto_dana,
      total_baru: offer.total,
    });
  }

  if (a.tujuan === TUJUAN_BAYAR.dana && order.status !== STATUS.menunggu_pembayaran) {
    throw new Error("Pesanan tidak menunggu pembayaran Dana Jastip.");
  }
  if (a.tujuan === TUJUAN_BAYAR.tambahan && order.status !== STATUS.menunggu_persetujuan_harga) {
    throw new Error("Tidak ada pembayaran tambahan yang menunggu.");
  }

  // Compare-and-set: dua notifikasi berbeda external_id tidak boleh mengkredit dua kali.
  const cas = await tx.jastipPaymentIntent.updateMany({
    where: { id: intent.id, status: { in: ["menunggu", "menyiapkan"] } },
    data: { status: "lunas" },
  });
  if (cas.count !== 1) {
    const terkini = await tx.jastipPaymentIntent.findUnique({ where: { id: intent.id } });
    if (terkini?.status === "lunas") return "sudah";
    throw new Error("Status intent berubah saat pembayaran diproses. Coba lagi.");
  }

  await tx.jastipPaymentEvent.create({
    data: {
      external_id: external,
      order_id: order.id,
      invoice: intent.invoice,
      amount: intent.bruto,
      tujuan: a.tujuan,
      status: "lunas",
      payload: a.payload ?? null,
    },
  });

  // Kunci ledger per intent (bukan per pesanan) agar tambahan T2/T3 tercatat terpisah.
  const ledgerIdem = intent.id;
  if (a.tujuan === TUJUAN_BAYAR.dana) {
    await terimaDana(tx, order.id, intent.neto_dana, ledgerIdem);
    await transisi(tx, order.id, STATUS.menunggu_pembayaran, STATUS.menunggu_pembelian, "sistem", {
      menunggu_pembelian_at: new Date(), updated_at: new Date(),
    });
    await kabarJastip(tx, order.pemesan_id, {
      kind: "sistem", title: "Dana Jastip lunas & ditahan",
      body: "Jastiper kini bisa mulai membeli.", href: `/jastiper/${order.id}`,
    });
  } else {
    await terimaTambahan(tx, order.id, intent.neto_dana, ledgerIdem);
    if (order.setuju_harga_at) {
      await transisi(tx, order.id, STATUS.menunggu_persetujuan_harga, STATUS.menunggu_pembelian, "pemesan", {
        total_dana: offer.total, updated_at: new Date(),
      });
      await kabarJastip(tx, order.pemesan_id, {
        kind: "sistem", title: "Pembayaran tambahan lunas",
        body: "Persetujuan harga selesai; Jastiper bisa mulai membeli.", href: `/jastiper/${order.id}`,
      });
    } else {
      await kabarJastip(tx, order.pemesan_id, {
        kind: "sistem", title: "Pembayaran tambahan diterima",
        body: "Menunggu persetujuan pemesan.", href: `/jastiper/${order.id}`,
      });
    }
  }
  return "lunas";
}

/** Jalur sandbox lama (tanpa intent). Dipertahankan untuk webhook uji & data sandbox. */
async function bayarLegacy(
  tx: JastipDb,
  order: JastipOrderRow,
  a: EventArgs,
  external: string,
): Promise<HasilBayar> {
  if (!modeSandbox()) throw new Error("Pembayaran Jastiper tanpa intent hanya untuk sandbox.");
  const offer = await tx.jastipOffer.findUniqueOrThrow({ where: { id: order.offer_id } });
  const expecting = a.tujuan === TUJUAN_BAYAR.dana
    ? offer.total
    : offer.total - order.total_dana;

  if (!Number.isInteger(a.amount) || a.amount <= 0 || a.amount !== expecting) {
    return catatPenolakan(tx, external, order, order.invoice, a, "nominal tidak cocok");
  }
  if (a.tujuan === TUJUAN_BAYAR.tambahan && order.dana_ditahan + a.amount !== offer.total) {
    return catatPenolakan(tx, external, order, order.invoice, a, "dana ditahan tidak cocok harga baru");
  }

  if (a.tujuan === TUJUAN_BAYAR.dana && order.status !== STATUS.menunggu_pembayaran) {
    throw new Error("Pesanan tidak menunggu pembayaran Dana Jastip.");
  }
  if (a.tujuan === TUJUAN_BAYAR.tambahan && order.status !== STATUS.menunggu_persetujuan_harga) {
    throw new Error("Tidak ada pembayaran tambahan yang menunggu.");
  }

  await tx.jastipPaymentEvent.create({
    data: {
      external_id: external,
      order_id: order.id,
      invoice: order.invoice,
      amount: a.amount,
      tujuan: a.tujuan,
      status: "lunas",
      payload: a.payload ?? null,
    },
  });

  if (a.tujuan === TUJUAN_BAYAR.dana) {
    await terimaDana(tx, order.id, a.amount, a.idem);
    await transisi(tx, order.id, STATUS.menunggu_pembayaran, STATUS.menunggu_pembelian, "sistem", {
      menunggu_pembelian_at: new Date(), updated_at: new Date(),
    });
    await kabarJastip(tx, order.pemesan_id, {
      kind: "sistem", title: "Dana Jastip lunas & ditahan",
      body: "Jastiper kini bisa mulai membeli.", href: `/jastiper/${order.id}`,
    });
  } else {
    await terimaTambahan(tx, order.id, a.amount, a.idem);
    if (order.setuju_harga_at) {
      await transisi(tx, order.id, STATUS.menunggu_persetujuan_harga, STATUS.menunggu_pembelian, "pemesan", {
        total_dana: offer.total, updated_at: new Date(),
      });
      await kabarJastip(tx, order.pemesan_id, {
        kind: "sistem", title: "Pembayaran tambahan lunas",
        body: "Persetujuan harga selesai; Jastiper bisa mulai membeli.", href: `/jastiper/${order.id}`,
      });
    } else {
      await kabarJastip(tx, order.pemesan_id, {
        kind: "sistem", title: "Pembayaran tambahan diterima",
        body: "Menunggu persetujuan pemesan.", href: `/jastiper/${order.id}`,
      });
    }
  }
  return "lunas";
}

export async function catatEventBayar(a: EventArgs): Promise<HasilBayar> {
  const external = validIdem(a.external_id);
  const idem = validIdem(a.idem);
  const ada = await jdb.jastipPaymentEvent.findUnique({ where: { external_id: external } });
  if (ada) return "sudah";

  try {
    return await jdb.$transaction(async (tx: JastipDb) => {
      const duplikat = await tx.jastipPaymentEvent.findUnique({ where: { external_id: external } });
      if (duplikat) return "sudah";

      const order = await ambilOrder(tx, a.order_id);
      if (idem !== order.idempotency_key) throw new Error("Idempotency key pembayaran harus sama dengan pesanan.");
      return a.invoice
        ? bayarIntent(tx, order, a, external)
        : bayarLegacy(tx, order, a, external);
    });
  } catch (e) {
    const sudah = await jdb.jastipPaymentEvent.findUnique({ where: { external_id: external } });
    if (sudah?.status === "lunas") return "sudah";
    throw e;
  }
}

/** Ringkasan tagihan yang dibayar pemesan: selalu dihitung ulang server dari snapshot penawaran. */
export async function tagihanJastip(orderId: string) {
  const o = await ambilOrder(jdb, orderId);
  const offer = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: o.offer_id } });
  const tambahan = o.status === STATUS.menunggu_persetujuan_harga
    ? Math.max(0, offer.total - o.dana_ditahan) : 0;
  return {
    order_id: o.id, invoice: o.invoice, status: o.status,
    total_dana: o.total_dana, sudah_dibayar: o.dibayar, tambahan_dibayar: o.tambahan_dibayar,
    sisa: o.status === STATUS.menunggu_pembayaran ? Math.max(0, o.total_dana - o.dibayar) : 0,
    tambahan,
    rincian: {
      harga_barang: offer.harga_barang, jasa_jastiper: offer.jasa_jastiper,
      biaya_layanan: offer.biaya_layanan, ongkir: offer.ongkir,
      biaya_pembayaran: offer.biaya_pembayaran, total: offer.total,
    },
  };
}
