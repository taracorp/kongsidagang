import "server-only";
import { saklarUji } from "@/lib/mode-uji";

// Klien KiriminAja Mitra API (express). Docs: github.com/kiriminaja/docs
// Env:
//   KIRIMINAJA_API_KEY   — Bearer token (dashboard → Integrasi). Kosong + KIRIMINAJA_MOCK=true → driver tiruan.
//   KIRIMINAJA_BASE_URL  — default produksi https://client.kiriminaja.com (sandbox: https://tdev.kiriminaja.com)
//   KIRIMINAJA_PIN       — PIN KA Credit; divalidasi sebelum request_pickup agar ongkir dipotong dari KA Credit.
// Ongkir dibayar platform dari KA Credit; ke user ditagih sebagai Saldo (rekber `ongkir`).

export type Wilayah = {
  district_id: number; // kecamatan_id
  subdistrict_id: number; // kelurahan_id
  full_address: string; // "Kelurahan, Kecamatan, Kota, Provinsi, Kodepos"
  zipcode: string;
};

export type Paket = { weight_g: number; length_cm: number; width_cm: number; height_cm: number; item_value: number };

export type Tarif = {
  courier: string;
  service_type: string;
  service_name: string;
  cost: number;
  insurance: number;
  etd: string | null;
  group: string;
  force_insurance?: boolean; // kurir mewajibkan asuransi (mis. J&T EZ)
};

export type Alamat = {
  name: string;
  phone: string;
  address: string;
  area: string;
  district_id: number;
  subdistrict_id: number;
  zipcode: string;
  lat: number;
  lng: number;
};

export type OrderInput = {
  order_id: string;
  sender: Alamat;
  receiver: Alamat;
  paket: Paket;
  tarif: Tarif;
  item_name: string;
  schedule: string; // "YYYY-MM-DD HH:mm:ss"
  qty?: number;
  note?: string;
  /**
   * Cara bayar ongkir ke KiriminAja. "credit" (default bila KIRIMINAJA_PIN ada) = potong saldo KA Credit, AWB langsung
   * diproses. "qris" = tagihan QRIS per pickup (member non-tempo); order terbentuk berstatus unpaid sampai dibayar.
   */
  bayar?: "credit" | "qris";
};

export type OrderHasil = {
  pickup_number: string | null;
  awb: string | null;
  payment_status?: string | null; // paid | unpaid
  raw?: unknown;
};

/** Hasil pelacakan (POST /api/mitra/tracking), dirangkum. */
export type Lacakan = {
  text: string;
  awb: string | null;
  sorting_code: string | null;
  service: string | null;
  service_name: string | null;
  delivered: boolean;
  histories: { at: string | null; status: string }[];
};

export type KurirDriver = {
  nama: "kiriminaja" | "tiruan";
  cariWilayah(q: string): Promise<Wilayah[]>;
  tarif(asal: Wilayah, tujuan: Wilayah, paket: Paket): Promise<Tarif[]>;
  jadwalPickup(): Promise<string>;
  buatOrder(o: OrderInput): Promise<OrderHasil>;
  batalkan(awb: string, alasan: string): Promise<{ text: string; data: unknown }>;
  lacak(orderIdAtauAwb: string): Promise<Lacakan>;
  saldoKredit(): Promise<number>; // saldo KA Credit (Rp)
};

const PHONE_RE = /^(08\d{8,12}|02\d{7,11}|628\d{8,12}|\+628\d{8,12})$/;

/** Normalisasi & validasi nomor HP sesuai aturan KiriminAja. */
export function normalisasiHp(raw: string): string {
  const s = raw.replace(/[\s-]/g, "");
  if (!PHONE_RE.test(s)) throw new Error("Nomor HP tidak valid (pakai 08… atau 628…).");
  return s;
}

/** Kodepos = segmen terakhir full_address bila berupa angka 5 digit. */
export function kodeposDari(full: string): string {
  const last = full.split(",").pop()?.trim() ?? "";
  return /^\d{5}$/.test(last) ? last : "";
}

/** Tarif termurah (ongkir + asuransi). */
export function termurah(list: Tarif[]): Tarif | null {
  return [...list].sort((x, y) => x.cost + x.insurance - (y.cost + y.insurance))[0] ?? null;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}
/**
 * Prefix Order ID yang terdaftar di akun KiriminAja (wajib; order lain ditolak "Format Order ID tidak sesuai").
 * Akun Kongsi: "KDG-". Bisa diubah lewat env KIRIMINAJA_ORDER_PREFIX.
 */
export function prefixOrder(): string {
  return process.env.KIRIMINAJA_ORDER_PREFIX || "KDG-";
}

/** Order ID unik ≤ 20 karakter berawalan prefix akun, mis. "KDG-U3F9K2A7B1". */
export function orderIdKurir(sisipan = ""): string {
  const acak = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  return `${prefixOrder()}${sisipan}${acak}`.slice(0, 20);
}

/** Slot pickup cadangan bila endpoint jadwal tidak menjawab: slot KiriminAja berikutnya (08/11/14/17 WIB), ≥ 1 jam lagi. */
export function slotPickupCadangan(now = new Date()): string {
  const SLOT = [8, 11, 14, 17];
  const wib = new Date(now.getTime() + 7 * 3600_000);
  const jam = wib.getUTCHours() + wib.getUTCMinutes() / 60 + 1;
  const hari = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate()));
  const slot = SLOT.find((h) => h >= jam);
  if (slot == null) hari.setUTCDate(hari.getUTCDate() + 1);
  const h = slot ?? SLOT[0];
  return `${hari.getUTCFullYear()}-${pad(hari.getUTCMonth() + 1)}-${pad(hari.getUTCDate())} ${pad(h)}:00:00`;
}

function fmtJakarta(d: Date) {
  const j = new Date(d.getTime() + 7 * 3600_000); // WIB
  return `${j.getUTCFullYear()}-${pad(j.getUTCMonth() + 1)}-${pad(j.getUTCDate())} ${pad(j.getUTCHours())}:${pad(j.getUTCMinutes())}:00`;
}

// ============================================================
// Driver asli
// ============================================================

/** KiriminAja MENJAWAB dengan penolakan (status false) → permintaan pasti tidak diproses. */
export class KiriminAjaError extends Error {}
/** Order terbentuk tetapi belum terbayar (saldo KA Credit/PIN bermasalah) → order ADA, perlu tindakan admin. */
export class KiriminAjaBelumBayar extends KiriminAjaError {}

function driverAsli(apiKey: string): KurirDriver {
  const base = (process.env.KIRIMINAJA_BASE_URL || "https://client.kiriminaja.com").replace(/\/$/, "");

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${base}/${path}`, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => null)) as ({ status?: boolean; text?: string } & T) | null;
    if (!res.ok || !json || json.status === false) {
      throw new KiriminAjaError(`KiriminAja: ${json?.text ?? `HTTP ${res.status}`}`);
    }
    return json;
  }

  /**
   * Untuk endpoint baca/idempoten (tracking, alamat, ongkir, jadwal, saldo, batal): ulangi bila KiriminAja
   * membalas galat sementara ("Unknown error" / "Oops, terjadi kesalahan"). JANGAN dipakai untuk request_pickup.
   */
  async function callUlang<T>(method: "GET" | "POST", path: string, body?: unknown, kali = 5): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await call<T>(method, path, body);
      } catch (e) {
        const sementara = /Unknown error|Oops, terjadi kesalahan|HTTP 5\d\d|timeout|fetch failed/i.test((e as Error).message);
        if (!sementara || i >= kali) throw e;
        await new Promise((r) => setTimeout(r, 1200 * i));
      }
    }
  }

  return {
    nama: "kiriminaja",

    async cariWilayah(q) {
      const r = await callUlang<{ data: { district_id: number; subdistrict_id: number; full_address: string }[] }>(
        "GET",
        `api/mitra/v6.1/addresses?search=${encodeURIComponent(q)}`,
      );
      return (r.data ?? []).slice(0, 20).map((w) => ({ ...w, zipcode: kodeposDari(w.full_address) }));
    },

    async tarif(asal, tujuan, p) {
      const r = await callUlang<{
        results: {
          service: string;
          service_type: string;
          service_name: string;
          cost: string;
          etd: string;
          group: string;
          insurance?: number;
          force_insurance?: boolean;
        }[];
      }>("POST", "api/mitra/v6.1/shipping_price", {
        origin: asal.district_id,
        subdistrict_origin: asal.subdistrict_id,
        destination: tujuan.district_id,
        subdistrict_destination: tujuan.subdistrict_id,
        weight: p.weight_g,
        length: p.length_cm,
        width: p.width_cm,
        height: p.height_cm,
        item_value: p.item_value,
        insurance: 1,
      });
      return (r.results ?? []).map((x) => ({
        courier: x.service,
        service_type: x.service_type,
        service_name: x.service_name,
        cost: Number(x.cost) || 0,
        insurance: Number(x.insurance) || 0,
        etd: x.etd ?? null,
        group: x.group,
        force_insurance: Boolean(x.force_insurance),
      }));
    },

    async jadwalPickup() {
      const r = await callUlang<{ schedules: { clock: string; expired: number; libur: boolean }[] }>(
        "POST",
        "api/mitra/v2/schedules",
      ).catch((e) => {
        // Endpoint jadwal kadang galat ("Oops…"); pakai slot standar berikutnya agar order tetap bisa dibuat.
        console.warn("[kiriminaja] jadwal pickup gagal, pakai slot cadangan:", (e as Error).message);
        return { schedules: [{ clock: slotPickupCadangan(), expired: Number.MAX_SAFE_INTEGER, libur: false }] };
      });
      const now = Date.now() / 1000;
      const s = (r.schedules ?? []).find((x) => !x.libur && x.expired > now);
      if (!s) throw new KiriminAjaError("KiriminAja: belum ada jadwal pickup tersedia.");
      return s.clock;
    },

    async buatOrder(o) {
      // Pembayaran ongkir: KA Credit (saldo akun KiriminAja) dengan PIN. Tanpa PIN, order berstatus "unpaid"
      // (harus dibayar QRIS manual) dan AWB tidak terbit.
      const pin = o.bayar === "qris" ? undefined : process.env.KIRIMINAJA_PIN;
      if (pin) {
        await call("POST", "api/mitra/v6.2/pin/validate", { pin }).catch((e) => {
          // Sandbox belum menyediakan endpoint ini ("Unable to find your endpoint target"); PIN tetap dikirim di body.
          if (!/Unable to find your endpoint/i.test((e as Error).message)) throw e;
        });
      }
      const r = await call<{
        pickup_number?: string;
        payment_status?: string;
        details?: { order_id: string; awb: string | null }[];
      }>(
        "POST",
        "api/mitra/v6.2/request_pickup",
        {
          ...(pin ? { payment_method: "credit", pin } : {}),
          address: o.sender.address + ", " + o.sender.area,
          phone: o.sender.phone,
          kecamatan_id: o.sender.district_id,
          kelurahan_id: o.sender.subdistrict_id,
          latitude: o.sender.lat,
          longitude: o.sender.lng,
          platform_name: "kongsidagang",
          name: o.sender.name,
          zipcode: o.sender.zipcode,
          schedule: o.schedule,
          packages: [
            {
              order_id: o.order_id,
              destination_name: o.receiver.name,
              destination_phone: o.receiver.phone,
              destination_address: o.receiver.address + ", " + o.receiver.area,
              destination_kecamatan_id: o.receiver.district_id,
              destination_kelurahan_id: o.receiver.subdistrict_id,
              destination_zipcode: o.receiver.zipcode,
              destination_latitude: o.receiver.lat,
              destination_longitude: o.receiver.lng,
              weight: o.paket.weight_g,
              width: o.paket.width_cm,
              height: o.paket.height_cm,
              length: o.paket.length_cm,
              qty: 1, // satu paket; jumlah barang ada di items[].qty (qty paket > 1 = beberapa koli → ongkir beda)
              item_value: o.paket.item_value,
              shipping_cost: o.tarif.cost,
              service: o.tarif.courier,
              service_type: o.tarif.service_type,
              insurance_amount: o.tarif.insurance,
              cod: 0,
              package_type_id: 7,
              item_name: o.item_name.slice(0, 100),
              drop: false,
              note: o.note ?? "Barter Kongsi Dagang",
              items: [
                {
                  name: o.item_name.slice(0, 100),
                  // KiriminAja menghitung berat tagih dari items (berat×qty, volume×qty): total item = isi paket,
                  // jadi berat & panjang dibagi rata per item (mis. 2 × 20×30×30 cm = 1 kardus 40×30×30 cm).
                  price: Math.round(o.paket.item_value / (o.qty ?? 1)),
                  weight: Math.max(1, Math.round(o.paket.weight_g / (o.qty ?? 1))),
                  width: o.paket.width_cm,
                  height: o.paket.height_cm,
                  length: Math.max(1, Math.round(o.paket.length_cm / (o.qty ?? 1))),
                  qty: o.qty ?? 1,
                },
              ],
            },
          ],
        },
      );
      if (o.bayar !== "qris" && r.payment_status && r.payment_status !== "paid") {
        throw new KiriminAjaBelumBayar(`KiriminAja: ongkir belum terbayar (${r.payment_status}). Cek saldo KA Credit & PIN.`);
      }
      return {
        pickup_number: r.pickup_number ?? null,
        awb: r.details?.[0]?.awb || null,
        payment_status: r.payment_status ?? null,
        raw: r,
      };
    },

    async batalkan(awb, alasan) {
      const r = await callUlang<{ text?: string; data?: unknown }>("POST", "api/mitra/v3/cancel_shipment", {
        awb,
        reason: alasan.slice(0, 200).padEnd(5, "."),
      });
      return { text: r.text ?? "", data: r.data ?? null };
    },

    async saldoKredit() {
      const r = await callUlang<{ results?: { balance?: number } }>("GET", "api/mitra/v6.2/credit/balance");
      return Number(r.results?.balance ?? 0);
    },

    async lacak(id) {
      const r = await callUlang<{
        text?: string;
        details?: { awb?: string | null; sorting_code?: string | null; service?: string; service_name?: string; delivered?: boolean };
        histories?: { created_at?: string; status?: string }[];
      }>("POST", "api/mitra/tracking", { order_id: id });
      return {
        text: r.text ?? "",
        awb: r.details?.awb ?? null,
        sorting_code: r.details?.sorting_code ?? null,
        service: r.details?.service ?? null,
        service_name: r.details?.service_name ?? null,
        delivered: Boolean(r.details?.delivered),
        histories: (r.histories ?? []).map((h) => ({ at: h.created_at ?? null, status: h.status ?? "" })),
      };
    },
  };
}

// ============================================================
// Driver tiruan (dev/uji tanpa API key)
// ============================================================

const WILAYAH_TIRUAN: Wilayah[] = [
  { district_id: 5788, subdistrict_id: 31554, full_address: "Sariharjo, Ngaglik, Sleman, DI Yogyakarta, 55581", zipcode: "55581" },
  { district_id: 5783, subdistrict_id: 31532, full_address: "Caturtunggal, Depok, Sleman, DI Yogyakarta, 55281", zipcode: "55281" },
  { district_id: 5507, subdistrict_id: 65005, full_address: "Wirobrajan, Wirobrajan, Kota Yogyakarta, DI Yogyakarta, 55252", zipcode: "55252" },
  { district_id: 3635, subdistrict_id: 46740, full_address: "Sawojajar, Kedungkandang, Kota Malang, Jawa Timur, 65139", zipcode: "65139" },
  { district_id: 2275, subdistrict_id: 46310, full_address: "Sidokerto, Mojowarno, Jombang, Jawa Timur, 61475", zipcode: "61475" },
];

let urutTiruan = 0;
const driverTiruan: KurirDriver = {
  nama: "tiruan",
  async cariWilayah(q) {
    const k = q.toLowerCase();
    return WILAYAH_TIRUAN.filter((w) => w.full_address.toLowerCase().includes(k));
  },
  async tarif(asal, tujuan, p) {
    const vol = (p.length_cm * p.width_cm * p.height_cm) / 6;
    const kg = Math.max(1, Math.ceil(Math.max(p.weight_g, vol) / 1000));
    const jauh = Math.abs(asal.district_id - tujuan.district_id) > 1000 ? 2 : 1;
    const ins = Math.ceil((p.item_value * 0.002) / 100) * 100;
    return [
      { courier: "jne", service_type: "REG23", service_name: "JNE Reguler (tiruan)", cost: 9_000 * jauh + 4_000 * (kg - 1), insurance: ins, etd: "2-3", group: "regular" },
      { courier: "jnt", service_type: "EZ", service_name: "J&T EZ (tiruan)", cost: 8_500 * jauh + 4_500 * (kg - 1), insurance: ins, etd: "2-4", group: "regular" },
    ];
  },
  async jadwalPickup() {
    return fmtJakarta(new Date(Date.now() + 2 * 3600_000));
  },
  // Skenario uji (hanya driver tiruan): KIRIMINAJA_MOCK_ORDER=putus → order terbentuk tetapi jawaban hilang;
  // KIRIMINAJA_MOCK_BATAL=success|pending|tolak; KIRIMINAJA_MOCK_LACAK=hilang → order tidak ditemukan.
  async buatOrder(o) {
    urutTiruan++;
    if (process.env.KIRIMINAJA_MOCK_ORDER === "putus") throw new Error("fetch failed (tiruan)");
    return { pickup_number: `MOCK-PID-${Date.now()}-${urutTiruan}`, awb: `MOCK${o.order_id}` };
  },
  async batalkan() {
    const m = process.env.KIRIMINAJA_MOCK_BATAL ?? "pending";
    if (m === "tolak") throw new KiriminAjaError("Paket sudah dijemput kurir (tiruan)");
    return { text: m === "success" ? "Paket dibatalkan (tiruan)" : "Paket akan dibatalkan (tiruan)", data: { success: m } };
  },
  async saldoKredit() {
    return 500_000;
  },
  async lacak(id) {
    if (process.env.KIRIMINAJA_MOCK_LACAK === "hilang") throw new KiriminAjaError("Paket tidak ditemukan (tiruan)");
    return {
      text: "Paket dibuat (tiruan)",
      awb: id.startsWith("MOCK") ? id : `MOCK${id}`,
      sorting_code: "JOG-JOG1000-TIRUAN",
      service: "jne",
      service_name: "REG",
      delivered: false,
      histories: [{ at: fmtJakarta(new Date()), status: "Paket dibuat oleh KiriminAja (tiruan)" }],
    };
  },
};

/** Driver aktif, atau null bila mode Kirim belum dikonfigurasi. */
export function kurir(): KurirDriver | null {
  const key = process.env.KIRIMINAJA_API_KEY;
  if (key) return driverAsli(key);
  if (saklarUji("KIRIMINAJA_MOCK")) return driverTiruan;
  return null;
}

/** Key/URL sandbox KiriminAja (https://tdev.kiriminaja.com): order tidak pernah dijemput kurir sungguhan. */
export function kurirSandbox(): boolean {
  return Boolean(process.env.KIRIMINAJA_API_KEY) && /tdev\.kiriminaja/i.test(process.env.KIRIMINAJA_BASE_URL ?? "");
}

/**
 * Mode Kirim terbuka untuk user? Tidak, selama key masih sandbox (user bisa membayar ongkir untuk paket yang
 * tak pernah dijemput) — kecuali KIRIMINAJA_IZINKAN_SANDBOX=true untuk uji internal.
 */
export function kirimAktif(): boolean {
  if (kurir() === null) return false;
  return !kurirSandbox() || process.env.KIRIMINAJA_IZINKAN_SANDBOX === "true";
}

/** Token yang wajib ada di header Authorization webhook (KiriminAja mengirim Bearer {api_key}). */
export function tokenWebhook(): string | null {
  if (process.env.KIRIMINAJA_API_KEY) return process.env.KIRIMINAJA_API_KEY;
  if (saklarUji("KIRIMINAJA_MOCK")) return "tiruan";
  return null;
}

/**
 * Semua token Bearer yang DITERIMA di webhook. Selain KIRIMINAJA_API_KEY (akun produksi), boleh ada
 * token tambahan lewat KIRIMINAJA_WEBHOOK_TOKENS (pisah koma) — dipakai saat UAT: callback dari akun
 * SANDBOX ditandatangani dengan key sandbox, sedangkan URL callback menunjuk ke produksi. Tanpa ini,
 * produksi (tanpa key) membalas 401 ke semua callback. Tetap aman: hanya token yang cocok persis lolos.
 */
export function tokenWebhookSet(): string[] {
  const set = new Set<string>();
  const utama = tokenWebhook();
  if (utama) set.add(utama);
  for (const t of (process.env.KIRIMINAJA_WEBHOOK_TOKENS ?? "").split(",")) {
    const v = t.trim();
    if (v) set.add(v);
  }
  return [...set];
}
