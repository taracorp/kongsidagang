"use client";

import { useState } from "react";

export function TombolUjiBayar({ invoice, token, amount }: { invoice: string; token: string; amount: number }) {
  const [pesan, setPesan] = useState("");
  const [loading, setLoading] = useState(false);

  async function kirim(status: "SUCCESS" | "FAILED") {
    setLoading(true);
    setPesan("");
    try {
      const res = await fetch("/api/jastiper/payment/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-jastip-uji-token": token },
        body: JSON.stringify({
          externalId: crypto.randomUUID(),
          invoice,
          status,
          amount,
          channel: "SANDBOX-UJI",
        }),
      });
      const j = (await res.json()) as { responseMessage?: string; error?: string };
      setPesan(j.error ?? j.responseMessage ?? "Webhook dikirim.");
    } catch {
      setPesan("Webhook uji gagal dikirim.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-6 space-y-3">
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={loading}
          onClick={() => kirim("SUCCESS")}
          className="rounded-[5px] border-2 border-kongsi-ink bg-kongsi-ok px-4 py-2 font-semibold text-white shadow-hard disabled:opacity-50"
        >
          Tandai lunas (uji)
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => kirim("FAILED")}
          className="rounded-[5px] border-2 border-kongsi-ink bg-kongsi-bad px-4 py-2 font-semibold text-white shadow-hard disabled:opacity-50"
        >
          Tandai gagal (uji)
        </button>
      </div>
      {pesan && <p className="text-[13px] font-semibold">{pesan}</p>}
    </div>
  );
}
