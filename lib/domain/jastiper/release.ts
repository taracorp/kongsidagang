import "server-only";
import { randomUUID } from "node:crypto";
import {
  jdb,
  type JastipDb,
  type JastipPaymentIntentRow,
  type JastipSettlementReleaseRow,
} from "./db";
import { STATUS } from "./aturan";
import { doku, type DokuDriver } from "@/lib/payment/doku";

/**
 * Guard pesanan sebelum settlement. Dipakai baik oleh persiapan per intent maupun
 * persiapan seluruh pesanan agar aturan konflik kepentingan dan status tidak berbeda.
 */
async function pastikanPesananSiapRelease(tx: JastipDb, orderId: string, adminUserId: string) {
  const order = await tx.jastipOrder.findUniqueOrThrow({ where: { id: orderId } });
  const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: order.jastiper_id } });
  if (order.pemesan_id === adminUserId || profil.user_id === adminUserId) {
    throw new Error("Pengurus tidak boleh melepas settlement pesanan miliknya sendiri.");
  }
  if (order.status !== STATUS.selesai || order.payout_status !== "antri") {
    throw new Error("Pesanan belum selesai atau pencairan tidak dalam antrean.");
  }
  const payout = await tx.jastipPayout.findUnique({ where: { order_id: order.id } });
  if (!payout || payout.status !== "antri") throw new Error("Payout mitra belum siap untuk settlement.");
  const sengketa = await tx.jastipDispute.findFirst({ where: { order_id: order.id, status: "terbuka" } });
  if (sengketa) throw new Error("Sengketa terbuka membekukan release settlement.");
  return order;
}

/**
 * Satu intent lunas → satu baris release dengan Request-Id tetap. Baris lama tidak
 * pernah diubah (termasuk status `tidak_pasti`) dan rekening/invoice/bruto harus cocok.
 */
async function siapkanSatuRelease(
  tx: JastipDb,
  intent: JastipPaymentIntentRow,
  bank: string,
): Promise<{ release: JastipSettlementReleaseRow; baru: boolean }> {
  if (intent.status !== "lunas" || !intent.provider_request_id || intent.bruto <= 0) {
    throw new Error("Invoice DOKU belum lunas atau Request-Id Checkout tidak tersedia.");
  }
  const lama = await tx.jastipSettlementRelease.findUnique({ where: { intent_id: intent.id } });
  if (lama) {
    if (lama.bank_account_id !== bank || lama.invoice !== intent.invoice ||
        lama.bruto !== intent.bruto || lama.checkout_request_id !== intent.provider_request_id) {
      throw new Error("Release lama berbeda rekening atau identitas invoice; perlu investigasi.");
    }
    return { release: lama, baru: false };
  }
  const release = await tx.jastipSettlementRelease.create({ data: {
    intent_id: intent.id, invoice: intent.invoice, bruto: intent.bruto,
    checkout_request_id: intent.provider_request_id, request_id: randomUUID(),
    bank_account_id: bank, status: "disiapkan",
  } });
  return { release, baru: true };
}

/**
 * Simpan identitas release untuk SATU intent sebelum ada HTTP ke DOKU. Bila pesanan
 * memiliki lebih dari satu invoice lunas, seluruh invoice harus disiapkan bersama
 * lewat `siapkanReleasePesanan` supaya tidak ada tambahan yang terlewat.
 */
export async function siapkanReleaseIntent(intentId: string, bankAccountId: string, adminUserId: string) {
  const bank = String(bankAccountId ?? "").trim();
  if (!bank || bank.length > 128 || !adminUserId) throw new Error("Rekening settlement atau identitas pengurus tidak valid.");
  return jdb.$transaction(async (tx) => {
    const intent = await tx.jastipPaymentIntent.findUniqueOrThrow({ where: { id: intentId } });
    const order = await pastikanPesananSiapRelease(tx, intent.order_id, adminUserId);
    const lunas = await tx.jastipPaymentIntent.findMany({
      where: { order_id: order.id, status: "lunas" }, select: { id: true },
    });
    if (lunas.length > 1) {
      const sudah = await tx.jastipSettlementRelease.findMany({
        where: { intent_id: { in: lunas.map((i) => i.id) } }, select: { id: true },
      });
      if (sudah.length !== lunas.length) {
        throw new Error(
          "Pesanan memiliki lebih dari satu invoice lunas; siapkan seluruh pesanan agar tidak ada invoice terlewat.",
        );
      }
    }
    return siapkanSatuRelease(tx, intent, bank);
  });
}

export type HasilSiapkanReleasePesanan = {
  order_id: string;
  /** Release untuk pokok dan SEMUA invoice tambahan, urut waktu intent dibuat. */
  releases: JastipSettlementReleaseRow[];
  /** Jumlah release baru pada pemanggilan ini; 0 berarti semuanya sudah pernah disiapkan. */
  dibuat: number;
  baru: boolean;
};

/**
 * Siapkan release untuk SELURUH invoice lunas dalam satu pesanan, atomik di DB:
 * pokok dan setiap tambahan (T2, T3, …) mendapat satu baris release. Tidak ada
 * panggilan HTTP/provider dan tidak mengekspos Server Action.
 *
 * - Hanya transaksi DB; satu query gagal membatalkan seluruh persiapan.
 * - Invoice aktif (`menunggu`/`menyiapkan`) atau lunas tanpa `provider_request_id`
 *   menolak seluruh pesanan. Attempt `batal`/`kedaluwarsa` diabaikan (sudah mati).
 * - Total neto invoice lunas wajib sama dengan dana yang masih ditahan, sehingga
 *   invoice tambahan yang terlewat tidak pernah dilepas sebagian.
 * - Pemanggilan ulang idempoten: identitas lama dipertahankan, termasuk `tidak_pasti`.
 */
export async function siapkanReleasePesanan(
  orderId: string,
  bankAccountId: string,
  adminUserId: string,
): Promise<HasilSiapkanReleasePesanan> {
  const bank = String(bankAccountId ?? "").trim();
  const id = String(orderId ?? "").trim();
  if (!id) throw new Error("Pesanan wajib dipilih.");
  if (!bank || bank.length > 128 || !adminUserId) throw new Error("Rekening settlement atau identitas pengurus tidak valid.");

  return jdb.$transaction(async (tx) => {
    const order = await pastikanPesananSiapRelease(tx, id, adminUserId);
    const semuaIntent = await tx.jastipPaymentIntent.findMany({
      where: { order_id: order.id }, orderBy: { created_at: "asc" },
    });
    if (semuaIntent.length === 0) throw new Error("Pesanan tidak memiliki invoice pembayaran.");

    // Invoice yang masih hidup dan belum lunas = pesanan belum benar-benar siap.
    const aktif = semuaIntent.find((i) => i.status === "menunggu" || i.status === "menyiapkan");
    if (aktif) {
      throw new Error(`Invoice ${aktif.invoice} belum lunas; seluruh persiapan release dibatalkan.`);
    }

    const lunas = semuaIntent.filter((i) => i.status === "lunas");
    if (lunas.length === 0) throw new Error("Tidak ada invoice lunas untuk dilepas.");
    if (!lunas.some((i) => i.jenis === "pokok")) {
      throw new Error("Invoice pokok yang lunas tidak ditemukan; release dibatalkan.");
    }

    let totalNeto = 0;
    for (const intent of lunas) {
      if (!intent.provider_request_id || intent.bruto <= 0 || intent.neto_dana <= 0) {
        throw new Error(
          `Invoice ${intent.invoice} lunas tetapi Request-Id Checkout atau nominal tidak tersedia; release dibatalkan.`,
        );
      }
      totalNeto += intent.neto_dana;
    }
    if (!Number.isSafeInteger(totalNeto) || totalNeto !== order.dana_ditahan) {
      throw new Error(
        `Dana ditahan Rp${order.dana_ditahan.toLocaleString("id-ID")} tidak cocok dengan total neto ` +
          `invoice lunas Rp${totalNeto.toLocaleString("id-ID")}; invoice tambahan mungkin terlewat. Release dibatalkan.`,
      );
    }

    const lunasIds = new Set(lunas.map((i) => i.id));
    const releaseLama = await tx.jastipSettlementRelease.findMany({
      where: { intent_id: { in: [...lunasIds] } },
    });
    for (const r of releaseLama) {
      const intent = lunas.find((i) => i.id === r.intent_id)!;
      if (r.bank_account_id !== bank || r.invoice !== intent.invoice ||
          r.bruto !== intent.bruto || r.checkout_request_id !== intent.provider_request_id) {
        throw new Error("Release lama berbeda rekening atau identitas invoice; perlu investigasi.");
      }
    }
    // Release untuk intent yang tidak lunas berarti data lama tidak konsisten.
    const semuaReleaseOrder = await tx.jastipSettlementRelease.findMany({
      where: { intent: { order_id: order.id } }, select: { intent_id: true },
    });
    if (semuaReleaseOrder.length !== releaseLama.length ||
        semuaReleaseOrder.some((r) => !lunasIds.has(r.intent_id))) {
      throw new Error("Ada release untuk invoice yang tidak lunas; perlu investigasi sebelum release ulang.");
    }

    const dibuat: JastipSettlementReleaseRow[] = [];
    for (const intent of lunas) {
      if (releaseLama.some((r) => r.intent_id === intent.id)) continue;
      const { release } = await siapkanSatuRelease(tx, intent, bank);
      dibuat.push(release);
    }

    const peta = new Map([...releaseLama, ...dibuat].map((r) => [r.intent_id, r]));
    return {
      order_id: order.id,
      releases: lunas.map((i) => peta.get(i.id)!),
      dibuat: dibuat.length,
      baru: dibuat.length > 0,
    };
  });
}

/**
 * Klaim release sebelum HTTP. Bahkan jika proses mati/timeout setelah klaim,
 * status tetap `tidak_pasti`; tidak ada pengiriman ulang otomatis. Operator wajib
 * mencocokkan Request-Id dan invoice di Back Office DOKU.
 * Belum diekspos sebagai Server Action sampai UAT provider dan gate produksi lulus.
 */
export async function kirimReleaseTercatat(releaseId: string, adminUserId: string, driver: DokuDriver | null = doku()) {
  if (!driver || driver.nama !== "doku") throw new Error("Driver release DOKU asli belum tersedia.");
  const klaim = await jdb.$transaction(async (tx) => {
    const r = await tx.jastipSettlementRelease.findUniqueOrThrow({ where: { id: releaseId } });
    const intent = await tx.jastipPaymentIntent.findUniqueOrThrow({ where: { id: r.intent_id } });
    const order = await tx.jastipOrder.findUniqueOrThrow({ where: { id: intent.order_id } });
    const profil = await tx.jastiperProfile.findUniqueOrThrow({ where: { id: order.jastiper_id } });
    if (order.pemesan_id === adminUserId || profil.user_id === adminUserId) {
      throw new Error("Pengurus tidak boleh melepas settlement pesanan miliknya sendiri.");
    }
    if (order.status !== STATUS.selesai || order.payout_status !== "antri" || intent.status !== "lunas") {
      throw new Error("Pesanan atau invoice tidak siap untuk release.");
    }
    const payout = await tx.jastipPayout.findUnique({ where: { order_id: order.id } });
    if (!payout || payout.status !== "antri") throw new Error("Payout mitra tidak dalam antrean.");
    if (await tx.jastipDispute.findFirst({ where: { order_id: order.id, status: "terbuka" } })) {
      throw new Error("Sengketa terbuka membekukan release settlement.");
    }
    if (r.status !== "disiapkan") {
      throw new Error("Release sudah dikirim atau berstatus tidak pasti; cocokkan di DOKU sebelum tindakan lain.");
    }
    if (r.invoice !== intent.invoice || r.bruto !== intent.bruto || r.checkout_request_id !== intent.provider_request_id) {
      throw new Error("Identitas release tidak cocok dengan invoice asli.");
    }
    // Jangan kirim satu invoice jika ada tambahan harga yang belum disiapkan.
    // Persiapan seluruh pesanan boleh idempoten, tetapi pengiriman baru boleh
    // mulai sesudah jumlah neto dan semua identitas release cocok dengan hold.
    const semuaIntent = await tx.jastipPaymentIntent.findMany({ where: { order_id: order.id } });
    if (semuaIntent.some((i) => i.status === "menunggu" || i.status === "menyiapkan")) {
      throw new Error("Masih ada invoice aktif yang belum lunas; release seluruh pesanan diperlukan.");
    }
    const lunas = semuaIntent.filter((i) => i.status === "lunas");
    const totalNeto = lunas.reduce((jumlah, i) => jumlah + i.neto_dana, 0);
    if (!lunas.some((i) => i.jenis === "pokok") || !Number.isSafeInteger(totalNeto) ||
        totalNeto !== order.dana_ditahan) {
      throw new Error("Total invoice lunas tidak cocok dengan dana ditahan; release dibatalkan.");
    }
    const semuaRelease = await tx.jastipSettlementRelease.findMany({
      where: { intent: { order_id: order.id } },
    });
    if (semuaRelease.length !== lunas.length || lunas.some((i) => !semuaRelease.some((s) =>
      s.intent_id === i.id && s.invoice === i.invoice && s.bruto === i.bruto &&
      s.checkout_request_id === i.provider_request_id && s.bank_account_id === r.bank_account_id
    ))) {
      throw new Error("Belum semua invoice lunas memiliki release yang cocok; kirim dibatalkan.");
    }
    const hasil = await tx.jastipSettlementRelease.updateMany({
      where: { id: r.id, status: "disiapkan" },
      data: { status: "tidak_pasti", error: "Menunggu respons DOKU atau rekonsiliasi." },
    });
    if (hasil.count !== 1) throw new Error("Release sedang diproses pengurus lain.");
    return r;
  });
  try {
    const hasil = await driver.lepasSettlement({
      invoice: klaim.invoice, amount: klaim.bruto,
      originalRequestId: klaim.checkout_request_id, requestId: klaim.request_id,
      settlementBankAccountId: klaim.bank_account_id,
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(hasil.settlementDate) ||
        !Number.isSafeInteger(hasil.settlementAmount) || hasil.settlementAmount < 0 ||
        hasil.settlementAmount > klaim.bruto || hasil.requestId !== klaim.request_id) {
      throw new Error("Respons release tidak cocok dengan catatan awal.");
    }
    const tersimpan = await jdb.jastipSettlementRelease.updateMany({
      where: { id: klaim.id, status: "tidak_pasti" },
      data: { status: "diterima", settlement_date: hasil.settlementDate,
        settlement_amount: hasil.settlementAmount, response_at: new Date(), error: null },
    });
    if (tersimpan.count !== 1) throw new Error("Catatan release berubah sebelum respons tersimpan.");
    return { status: "diterima" as const, settlementDate: hasil.settlementDate, settlementAmount: hasil.settlementAmount };
  } catch (e) {
    await jdb.jastipSettlementRelease.updateMany({
      where: { id: klaim.id, status: "tidak_pasti" },
      data: { error: `Respons tidak pasti: ${e instanceof Error ? e.message : "galat tidak dikenal"}`.slice(0, 300) },
    });
    throw new Error("Release DOKU berstatus tidak pasti; cocokkan invoice dan Request-Id di Back Office. Jangan ulangi otomatis.");
  }
}
