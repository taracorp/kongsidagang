// Uji tanpa jaringan: payload Checkout Jastip harus meminta hold settlement.
import assert from "node:assert/strict";

async function main() {
  process.env.DOKU_MOCK = "false";
  process.env.DOKU_CLIENT_ID = "uji-client";
  process.env.DOKU_SECRET_KEY = "uji-secret";
  process.env.DOKU_BASE_URL = "https://api-sandbox.doku.com";
  const { doku, waktuKedaluwarsaCheckout } = await import("@/lib/payment/doku");
  const asli = globalThis.fetch;
  const tangkapan: { payload: Record<string, unknown> | null } = { payload: null };
  let requestHeader: string | null = null;
  let rusak: "invoice" | "nominal" | "tanggal" | null = null;
  globalThis.fetch = async (_url, init) => {
    tangkapan.payload = JSON.parse(String(init?.body));
    requestHeader = new Headers(init?.headers).get("Request-Id");
    const order = tangkapan.payload?.order as { invoice_number: string; amount: number };
    return new Response(JSON.stringify({
      message: ["SUCCESS"],
      response: {
        order: { invoice_number: rusak === "invoice" ? "INV-LAIN" : order.invoice_number,
          amount: rusak === "nominal" ? order.amount + 1 : order.amount, currency: "IDR" },
        payment: { url: "https://uji.example/bayar", expired_date: rusak === "tanggal" ? "20990230100000" : "20990101100000" },
      },
    }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const driver = doku();
    assert.equal(driver?.nama, "doku");
    const hasil = await driver!.buatCheckout({
      invoice: "JT-UJI-HOLD", amount: 100_000, itemName: "Dana Jastip",
      customer: { id: "u1", name: "Pemesan", email: "uji@example.com" },
      callbackUrl: "https://uji.example/kembali", dueMinutes: 30,
      metode: "QRIS", holdSettlement: true, requestId: "checkout-id-tetap-1",
    });
    assert.equal((tangkapan.payload?.additional_info as { hold_settlement?: boolean })?.hold_settlement, true);
    assert.equal(hasil.requestId, "checkout-id-tetap-1");
    assert.equal(hasil.requestId, requestHeader);
    assert.equal(hasil.expiresAt.toISOString(), "2099-01-01T03:00:00.000Z");
    assert.equal(waktuKedaluwarsaCheckout("20240712104711").toISOString(), "2024-07-12T03:47:11.000Z");
    await driver!.buatCheckout({
      invoice: "BELANJA-UJI", amount: 50_000, itemName: "Belanja",
      customer: { id: "u1", name: "Pemesan", email: "uji@example.com" },
      callbackUrl: "https://uji.example/kembali", dueMinutes: 30,
    });
    assert.equal((tangkapan.payload?.additional_info as { hold_settlement?: boolean })?.hold_settlement, undefined);
    const ulang = { invoice: "JT-UJI-GAGAL", amount: 100_000, itemName: "Dana Jastip",
      customer: { id: "u1", name: "Pemesan", email: "uji@example.com" },
      callbackUrl: "https://uji.example/kembali", dueMinutes: 30 };
    rusak = "invoice";
    await assert.rejects(() => driver!.buatCheckout(ulang), /Identitas atau nominal/);
    rusak = "nominal";
    await assert.rejects(() => driver!.buatCheckout(ulang), /Identitas atau nominal/);
    rusak = "tanggal";
    await assert.rejects(() => driver!.buatCheckout(ulang), /Tanggal kedaluwarsa/);
    console.log("DOKU Checkout Jastip: hold_settlement=true dan Request-Id asli tersedia.");
  } finally {
    globalThis.fetch = asli;
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
