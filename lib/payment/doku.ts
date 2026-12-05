import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { saklarUji } from "@/lib/mode-uji";

// DOKU Checkout (non-SNAP). Rujukan: plugin resmi doku-woocommerce-plugin (JokulCheckoutService,
// JokulNotificationService, JokulCheckStatusService).
// Env:
//   DOKU_CLIENT_ID, DOKU_SECRET_KEY  — dari DOKU Back Office → Integration → API Keys (sandbox & produksi berbeda)
//   DOKU_BASE_URL                    — https://api.doku.com (default, produksi) | https://api-sandbox.doku.com
//   DOKU_MOCK=true                   — tanpa kredensial: driver tiruan untuk dev/uji
// Notifikasi: daftarkan https://<domain>/api/doku/notifikasi di Back Office (Payment Settings → Notification URL).

export const PATH_NOTIFIKASI = "/api/doku/notifikasi";

export type CheckoutInput = {
  invoice: string;
  amount: number;
  itemName: string;
  customer: { id: string; name: string; email: string };
  callbackUrl: string; // kembali ke aplikasi setelah bayar
  dueMinutes: number;
  metode?: string; // batasi halaman DOKU ke satu metode (biaya sudah dihitung untuk metode ini)
  requestId?: string; // idempotensi dari DB bila panggilan Checkout harus direkonsiliasi
  holdSettlement?: boolean; // Jastip: minta DOKU menahan settlement sampai release terverifikasi
  lineItems?: { name: string; price: number; quantity: number }[]; // jumlahnya harus = amount
};

/**
 * DOKU hanya menerima a-z A-Z 0-9 spasi . - / + , = _ : ' @ % ( ) pada nama item/pelanggan.
 * Karakter lain (mis. "—", "·", "×", emoji) diganti/dibuang agar checkout tidak ditolak "Invalid character".
 */
export function teksDoku(s: string, maks = 64): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[—–·•×→]/g, "-")
    .replace(/&/g, "dan")
    .replace(/[^a-zA-Z0-9 .\-/+,=_:'@%()]/g, "")
    .replace(/\s+/g, " ")
    .replace(/(\s*-\s*)+/g, " - ")
    .trim()
    .slice(0, maks)
    .trim() || "Kongsi Dagang";
}

export type CheckoutHasil = { url: string; expiresAt: Date; requestId?: string };

export type StatusTransaksi = "SUCCESS" | "FAILED" | "PENDING" | "EXPIRED" | "UNKNOWN";

export type ReleaseSettlementInput = {
  invoice: string;
  amount: number; // bruto Checkout yang asli, bukan neto ledger
  originalRequestId: string; // Request-Id yang dikirim saat Checkout
  requestId: string; // kunci idempotensi release, harus tersimpan sebelum panggilan jaringan
  settlementBankAccountId: string; // rekening Kongsi terverifikasi di Back Office
};

export type ReleaseSettlementHasil = { settlementDate: string; settlementAmount: number; requestId: string };

export type DokuDriver = {
  nama: "doku" | "tiruan";
  buatCheckout(i: CheckoutInput): Promise<CheckoutHasil>;
  cekStatus(invoice: string): Promise<{
    status: StatusTransaksi; amount: number | null; channel: string | null;
    invoice?: string | null; originalRequestId?: string | null;
  }>;
  lepasSettlement(i: ReleaseSettlementInput): Promise<ReleaseSettlementHasil>;
};

/** Timestamp ISO8601 UTC tanpa milidetik, mis. 2026-10-06T03:00:00Z. */
export function stempelWaktu(d = new Date()) {
  return d.toISOString().slice(0, 19) + "Z";
}

/** Checkout mengirim expired_date yyyyMMddHHmmss dalam WIB (UTC+7). */
export function waktuKedaluwarsaCheckout(raw: unknown): Date {
  if (typeof raw !== "string" || !/^\d{14}$/.test(raw)) {
    throw new Error("DOKU: Waktu kedaluwarsa Checkout tidak valid.");
  }
  const tahun = Number(raw.slice(0, 4));
  const bulan = Number(raw.slice(4, 6));
  const hari = Number(raw.slice(6, 8));
  const jam = Number(raw.slice(8, 10));
  const menit = Number(raw.slice(10, 12));
  const detik = Number(raw.slice(12, 14));
  const kalender = new Date(Date.UTC(tahun, bulan - 1, hari, jam, menit, detik));
  if (kalender.getUTCFullYear() !== tahun || kalender.getUTCMonth() + 1 !== bulan ||
      kalender.getUTCDate() !== hari || kalender.getUTCHours() !== jam ||
      kalender.getUTCMinutes() !== menit || kalender.getUTCSeconds() !== detik) {
    throw new Error("DOKU: Tanggal kedaluwarsa Checkout tidak valid.");
  }
  return new Date(kalender.getTime() - 7 * 3_600_000);
}

/** Signature non-SNAP: HMACSHA256=base64(HMAC(secret, komponen)). Digest hanya bila ada body. */
export function tandaTangan(
  secret: string,
  h: { clientId: string; requestId: string; timestamp: string; target: string },
  body?: string,
): string {
  let raw = `Client-Id:${h.clientId}\nRequest-Id:${h.requestId}\nRequest-Timestamp:${h.timestamp}\nRequest-Target:${h.target}`;
  if (body !== undefined) raw += `\nDigest:${createHash("sha256").update(body).digest("base64")}`;
  return "HMACSHA256=" + createHmac("sha256", secret).update(raw).digest("base64");
}

/** Verifikasi notifikasi DOKU atas body MENTAH (jangan parse lalu serialisasi ulang). */
export function verifikasiNotifikasi(
  cfg: { clientId: string; secret: string },
  headers: { clientId: string | null; requestId: string | null; timestamp: string | null; signature: string | null },
  rawBody: string,
  target = PATH_NOTIFIKASI,
): boolean {
  const { clientId, requestId, timestamp, signature } = headers;
  if (!clientId || !requestId || !timestamp || !signature) return false;
  if (clientId !== cfg.clientId) return false;
  const harap = tandaTangan(cfg.secret, { clientId, requestId, timestamp, target }, rawBody);
  const a = Buffer.from(signature);
  const b = Buffer.from(harap);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Respons finance DOKU ditandatangani dengan Response-Timestamp dan digest body mentah. */
export function verifikasiResponsDoku(
  cfg: { clientId: string; secret: string },
  headers: { clientId: string | null; requestId: string | null; timestamp: string | null; signature: string | null },
  rawBody: string, target: string,
): boolean {
  const { clientId, requestId, timestamp, signature } = headers;
  if (!clientId || !requestId || !timestamp || !signature || clientId !== cfg.clientId) return false;
  const raw = `Client-Id:${clientId}\nRequest-Id:${requestId}\nResponse-Timestamp:${timestamp}\nRequest-Target:${target}\nDigest:${createHash("sha256").update(rawBody).digest("base64")}`;
  const harap = "HMACSHA256=" + createHmac("sha256", cfg.secret).update(raw).digest("base64");
  const a = Buffer.from(signature);
  const b = Buffer.from(harap);
  return a.length === b.length && timingSafeEqual(a, b);
}

function petaStatus(s: unknown): StatusTransaksi {
  const v = String(s ?? "").toUpperCase();
  return v === "SUCCESS" || v === "FAILED" || v === "PENDING" || v === "EXPIRED" ? v : "UNKNOWN";
}

// ============================================================
// Driver asli
// ============================================================

function driverAsli(clientId: string, secret: string): DokuDriver {
  const base = (process.env.DOKU_BASE_URL || "https://api.doku.com").replace(/\/$/, "");

  async function kirim(method: "GET" | "POST", target: string, payload?: unknown, idTetap?: string) {
    const requestId = idTetap ?? randomUUID();
    const timestamp = stempelWaktu();
    const body = payload === undefined ? undefined : JSON.stringify(payload);
    const res = await fetch(base + target, {
      method,
      headers: {
        "Content-Type": "application/json",
        "Client-Id": clientId,
        "Request-Id": requestId,
        "Request-Timestamp": timestamp,
        ...(body === undefined ? { "Request-Target": target } : {}),
        Signature: tandaTangan(secret, { clientId, requestId, timestamp, target }, body),
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !json) {
      const err = (json?.error as { message?: string } | undefined)?.message ?? (json?.message as string[] | undefined)?.join(", ");
      throw new Error(`DOKU: ${err ?? `HTTP ${res.status}`}`);
    }
    return { json, requestId };
  }

  return {
    nama: "doku",
    async buatCheckout(i) {
      const { json: r, requestId } = await kirim("POST", "/checkout/v1/payment", {
        order: {
          invoice_number: i.invoice,
          amount: i.amount,
          currency: "IDR",
          callback_url: i.callbackUrl,
          callback_url_result: i.callbackUrl,
          auto_redirect: true,
          line_items: (i.lineItems ?? [{ name: i.itemName, price: i.amount, quantity: 1 }]).map((x) => ({
            name: teksDoku(x.name),
            price: x.price,
            quantity: x.quantity,
          })),
        },
        payment: { payment_due_date: i.dueMinutes, ...(i.metode ? { payment_method_types: [i.metode] } : {}) },
        customer: { id: i.customer.id, name: teksDoku(i.customer.name), email: i.customer.email },
        additional_info: {
          integration: { name: "kongsidagang", version: "1.0" },
          ...(i.holdSettlement ? { hold_settlement: true } : {}),
        },
      }, i.requestId);
      const response = r.response as {
        order?: { invoice_number?: string; amount?: string | number; currency?: string };
        payment?: { url?: string; expired_date?: string };
      } | undefined;
      if (!Array.isArray(r.message) || r.message[0] !== "SUCCESS" ||
          response?.order?.invoice_number !== i.invoice ||
          Number(response.order.amount) !== i.amount ||
          (response.order.currency !== undefined && response.order.currency !== "IDR")) {
        throw new Error("DOKU: Identitas atau nominal respons Checkout tidak cocok.");
      }
      const pay = response.payment;
      if (!pay?.url) throw new Error("DOKU: URL pembayaran tidak diterima.");
      const expiresAt = waktuKedaluwarsaCheckout(pay.expired_date);
      if (expiresAt.getTime() <= Date.now()) throw new Error("DOKU: Checkout sudah kedaluwarsa.");
      let url: URL;
      try { url = new URL(pay.url); }
      catch { throw new Error("DOKU: URL pembayaran tidak valid."); }
      if (url.protocol !== "https:") throw new Error("DOKU: URL pembayaran harus HTTPS.");
      return { url: url.toString(), expiresAt, requestId };
    },
    async cekStatus(invoice) {
      const { json: r } = await kirim("GET", `/orders/v1/status/${encodeURIComponent(invoice)}`);
      const trx = r.transaction as { status?: string; original_request_id?: string } | undefined;
      const order = r.order as { invoice_number?: string; amount?: number } | undefined;
      const channel = (r.channel as { id?: string } | undefined)?.id ?? null;
      return {
        status: petaStatus(trx?.status), amount: order?.amount != null ? Number(order.amount) : null, channel,
        invoice: order?.invoice_number ?? null, originalRequestId: trx?.original_request_id ?? null,
      };
    },
    async lepasSettlement(i) {
      if (process.env.NODE_ENV === "production" &&
          (process.env.JASTIPER_GATE_DITANDATANGANI !== "true" || process.env.JASTIPER_DOKU_RELEASE_ACTIVE !== "true")) {
        throw new Error("Release settlement produksi Jastiper belum diaktifkan dan disahkan.");
      }
      if (!i.invoice || !i.originalRequestId || !i.requestId || !i.settlementBankAccountId ||
          !Number.isSafeInteger(i.amount) || i.amount <= 0) {
        throw new Error("Data release settlement tidak lengkap atau nominal tidak valid.");
      }
      if (process.env.NODE_ENV === "production" && process.env.JASTIPER_DOKU_SETTLEMENT_BANK_ID !== i.settlementBankAccountId) {
        throw new Error("Rekening settlement belum diverifikasi untuk Jastiper.");
      }
      const target = "/finance/v1/release";
      const timestamp = stempelWaktu();
      const body = JSON.stringify({
        order: { invoice_number: i.invoice, amount: i.amount, currency: "IDR" },
        transaction: { original_request_id: i.originalRequestId },
        override_settlement: [{ bank_account_settlement_id: i.settlementBankAccountId, value: 100, type: "PERCENTAGE" }],
      });
      const res = await fetch(base + target, {
        method: "POST", cache: "no-store", signal: AbortSignal.timeout(30_000), body,
        headers: {
          "Content-Type": "application/json", "Client-Id": clientId, "Request-Id": i.requestId,
          "Request-Timestamp": timestamp,
          Signature: tandaTangan(secret, { clientId, requestId: i.requestId, timestamp, target }, body),
        },
      });
      const raw = await res.text();
      if (!res.ok) throw new Error(`DOKU release: HTTP ${res.status}; status perlu direkonsiliasi sebelum retry.`);
      if (!verifikasiResponsDoku({ clientId, secret }, {
        clientId: res.headers.get("Client-Id"), requestId: res.headers.get("Request-Id"),
        timestamp: res.headers.get("Response-Timestamp"), signature: res.headers.get("Signature"),
      }, raw, target) || res.headers.get("Request-Id") !== i.requestId) {
        throw new Error("Tanda tangan atau Request-Id respons release DOKU tidak cocok; status perlu direkonsiliasi.");
      }
      let parsed: Record<string, unknown>;
      try { parsed = JSON.parse(raw) as Record<string, unknown>; }
      catch { throw new Error("Respons release DOKU bukan JSON; status perlu direkonsiliasi."); }
      const order = parsed.order as { invoice_number?: string; amount?: number; currency?: string } | undefined;
      const trx = parsed.transaction as { original_request_id?: string; settlement_date?: string; settlement_amount?: number } | undefined;
      if (order?.invoice_number !== i.invoice || Number(order.amount) !== i.amount || order.currency !== "IDR" ||
          trx?.original_request_id !== i.originalRequestId ||
          !/^\d{4}-\d{2}-\d{2}$/.test(trx.settlement_date ?? "") ||
          !Number.isFinite(trx.settlement_amount) || Number(trx.settlement_amount) < 0 || Number(trx.settlement_amount) > i.amount) {
        throw new Error("Isi respons release DOKU tidak cocok; status perlu direkonsiliasi.");
      }
      return { settlementDate: trx.settlement_date!, settlementAmount: Number(trx.settlement_amount), requestId: i.requestId };
    },
  };
}

// ============================================================
// Driver tiruan: "halaman bayar" lokal yang mensimulasikan DOKU.
// ============================================================

const driverTiruan: DokuDriver = {
  nama: "tiruan",
  async buatCheckout(i) {
    return { url: `/pakhuis/isi/tiruan?invoice=${encodeURIComponent(i.invoice)}`, expiresAt: new Date(Date.now() + i.dueMinutes * 60_000) };
  },
  // Skenario uji: DOKU_MOCK_STATUS='{"<invoice>":{"status":"SUCCESS","amount":123}}' (hanya driver tiruan).
  async cekStatus(invoice) {
    let peta: Record<string, { status: StatusTransaksi; amount?: number }> = {};
    try {
      peta = JSON.parse(process.env.DOKU_MOCK_STATUS ?? "{}");
    } catch {}
    const m = peta[invoice];
    return m ? { status: m.status, amount: m.amount ?? null, channel: "QRIS", invoice }
      : { status: "PENDING", amount: null, channel: null, invoice };
  },
  async lepasSettlement() {
    throw new Error("Release settlement tidak disimulasikan oleh driver tiruan; gunakan uji API sandbox DOKU.");
  },
};

export function dokuConfig(): { clientId: string; secret: string } | null {
  const clientId = process.env.DOKU_CLIENT_ID;
  const secret = process.env.DOKU_SECRET_KEY;
  return clientId && secret ? { clientId, secret } : null;
}

/** Driver aktif: kredensial → DOKU; DOKU_MOCK=true → tiruan; selain itu null. */
export function doku(): DokuDriver | null {
  if (saklarUji("DOKU_MOCK")) return driverTiruan;
  const c = dokuConfig();
  return c ? driverAsli(c.clientId, c.secret) : null;
}
