// Uji kontrak HTTP release tanpa memanggil jaringan atau memindahkan uang.
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";

const CLIENT = "uji-client";
const SECRET = "uji-secret";
const TARGET = "/finance/v1/release";

function responsDoku(raw: string, requestId: string, sah = true) {
  const timestamp = "2026-12-05T03:00:00Z";
  const stringToSign = `Client-Id:${CLIENT}\nRequest-Id:${requestId}\nResponse-Timestamp:${timestamp}\nRequest-Target:${TARGET}\nDigest:${createHash("sha256").update(raw).digest("base64")}`;
  const signature = "HMACSHA256=" + createHmac("sha256", SECRET).update(stringToSign).digest("base64");
  return new Response(raw, { status: 200, headers: {
    "Client-Id": CLIENT, "Request-Id": requestId, "Response-Timestamp": timestamp,
    Signature: sah ? signature : "HMACSHA256=rusak",
  } });
}

async function main() {
  process.env.DOKU_MOCK = "false";
  process.env.DOKU_CLIENT_ID = CLIENT;
  process.env.DOKU_SECRET_KEY = SECRET;
  process.env.DOKU_BASE_URL = "https://api-sandbox.doku.com";
  const { doku, tandaTangan } = await import("@/lib/payment/doku");
  const asli = globalThis.fetch;
  const nodeEnvAwal = process.env.NODE_ENV;
  const input = {
    invoice: "JT-UJI-RELEASE", amount: 104_000, originalRequestId: "checkout-asli-1",
    requestId: "release-tetap-1", settlementBankAccountId: "SBA-UJI-KONGSI",
  };
  let payload: Record<string, unknown> | null = null;
  let header: Headers | null = null;
  let panggilan = 0;
  let mode: "sah" | "nominal-salah" | "tanda-rusak" = "sah";
  globalThis.fetch = async (url, init) => {
    panggilan++;
    assert.equal(String(url), "https://api-sandbox.doku.com/finance/v1/release");
    payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    header = new Headers(init?.headers);
    const amount = mode === "nominal-salah" ? 999 : input.amount;
    return responsDoku(JSON.stringify({
      order: { invoice_number: input.invoice, amount, currency: "IDR" },
      transaction: { original_request_id: input.originalRequestId, settlement_date: "2026-12-06", settlement_amount: 100_000 },
    }), input.requestId, mode !== "tanda-rusak");
  };
  try {
    const driver = doku();
    assert.equal(driver?.nama, "doku");
    const hasil = await driver!.lepasSettlement(input);
    assert.equal(hasil.settlementAmount, 100_000);
    assert.equal(hasil.requestId, input.requestId);
    assert.deepEqual(payload, {
      order: { invoice_number: input.invoice, amount: input.amount, currency: "IDR" },
      transaction: { original_request_id: input.originalRequestId },
      override_settlement: [{ bank_account_settlement_id: input.settlementBankAccountId, value: 100, type: "PERCENTAGE" }],
    });
    const h = header as Headers | null;
    assert.ok(h);
    assert.equal(h.get("Request-Id"), input.requestId);
    assert.equal(h.get("Signature"), tandaTangan(SECRET, {
      clientId: CLIENT, requestId: input.requestId,
      timestamp: h.get("Request-Timestamp")!, target: TARGET,
    }, JSON.stringify(payload)));
    mode = "nominal-salah";
    await assert.rejects(() => driver!.lepasSettlement(input), /Isi respons release DOKU tidak cocok/);
    mode = "tanda-rusak";
    await assert.rejects(() => driver!.lepasSettlement(input), /Tanda tangan atau Request-Id/);
    Reflect.set(process.env, "NODE_ENV", "production");
    const sebelum = panggilan;
    // Mode produksi tetap wajib memakai gate, sekalipun URL memakai alias/sandbox.
    await assert.rejects(() => doku()!.lepasSettlement(input), /belum diaktifkan dan disahkan/);
    assert.equal(panggilan, sebelum);
    process.env.JASTIPER_GATE_DITANDATANGANI = "true";
    process.env.JASTIPER_DOKU_RELEASE_ACTIVE = "true";
    await assert.rejects(() => doku()!.lepasSettlement(input), /Rekening settlement belum diverifikasi/);
    assert.equal(panggilan, sebelum);
    process.env.DOKU_BASE_URL = "https://api.doku.com";
    await assert.rejects(() => doku()!.lepasSettlement(input), /Rekening settlement belum diverifikasi/);
    assert.equal(panggilan, sebelum);
    console.log("DOKU release: payload, signature, nominal, dan gate produksi lulus tanpa jaringan.");
  } finally {
    globalThis.fetch = asli;
    delete process.env.JASTIPER_GATE_DITANDATANGANI;
    delete process.env.JASTIPER_DOKU_RELEASE_ACTIVE;
    if (nodeEnvAwal === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", nodeEnvAwal);
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
