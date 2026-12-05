// Uji idempotensi & race condition Jastiper terhadap kongsi_dev (TIDAK dijalankan otomatis; butuh DB &
// migrasi 20261127000000_jastiper sudah di-apply ke kongsi_dev oleh PM/CTO):
//   npx tsx --conditions=react-server scripts/uji/jastiper/db.ts
// Script hanya memakai data uji berprefix "uji-jast-" dan membersihkannya di akhir.

import { config } from "dotenv";
config({ path: ".env.local" });
process.env.JASTIPER_MODE_SANDBOX = "true";

async function main() {
  const { jdb } = await import("@/lib/domain/jastiper/db");
  const J = await import("@/lib/domain/jastiper/indeks");
  let gagal = 0;
  const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) gagal++; };

  const ids = ["uji-jast-p1", "uji-jast-p2", "uji-jast-j1", "uji-jast-admin"];
  const [P1, P2, J1, ADM] = ids;
  const bersih = async () => {
    const profil = await jdb.jastiperProfile.findFirst({ where: { user_id: J1 } });
    const orders = await jdb.jastipOrder.findMany({ where: { pemesan_id: { in: [P1, P2] } } });
    for (const o of orders) {
      await jdb.jastipPayout.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipDispute.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipProofAccess.deleteMany({ where: { proof: { order_id: o.id } } });
      await jdb.jastipProof.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipHandover.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentIntent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipPaymentEvent.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipFundTransaction.deleteMany({ where: { order_id: o.id } });
      await jdb.jastipOrder.deleteMany({ where: { id: o.id } });
    }
    await jdb.jastipOffer.deleteMany({ where: { dibuat_oleh: { in: ids } } });
    if (profil) await jdb.jastiperProfile.deleteMany({ where: { id: profil.id } });
    await jdb.user.deleteMany({ where: { id: { in: ids } } });
  };
  await bersih();
  for (const id of ids) await jdb.user.create({ data: { id, name: id, email: `${id}@uji.local` } });
  await jdb.staffRole.create({ data: { user_id: ADM, role: "admin" } });
  const profil = await jdb.jastiperProfile.create({ data: { user_id: J1, status: "aktif" } });

  try {
    const offer = await J.buatOpenJastip(J1, {
      judul: "Barang uji Jastip", foto_url: "/uploads/uji.jpg", kuota: 1,
      tenggat_slot: new Date(Date.now() + 3_600_000), tenggat_event: new Date(Date.now() + 86_400_000),
      biaya: { harga_barang: 100_000, jasa_jastiper: 10_000 },
    });
    ok(offer.status === "terbit" && offer.total === 110_000, "penawaran terbit dengan snapshot biaya");

    // RC-01: satu slot, dua pemesan
    const [a, b] = await Promise.all([
      J.terimaPenawaran(P1, offer.id, "uji-idem-p1"),
      J.terimaPenawaran(P2, offer.id, "uji-idem-p2"),
    ].map((p) => p.catch((e: Error) => ({ error: e.message }))));
    const sukses = [a, b].filter((x) => "order" in x).length;
    ok(sukses === 1, "RC-01: hanya satu pemesan mendapat slot terakhir");

    const order = ("order" in a ? a.order : "order" in b ? b.order : null);
    if (!order) throw new Error("tidak ada pesanan berhasil");
    const idem = order.idempotency_key;
    const bayar = () => J.catatEventBayar({ external_id: "uji-ext-1", order_id: order.id, amount: 110_000,
      tujuan: "dana" as const, idem });
    ok((await bayar()) === "lunas", "pembayaran dana lunas");
    ok((await bayar()) === "sudah", "RC-02: replay webhook → sudah");
    const after = await jdb.jastipOrder.findUniqueOrThrow({ where: { id: order.id } });
    ok(after.status === J.STATUS.menunggu_pembelian && after.dibayar === 110_000, "satu ledger, satu status");
    ok((await J.saldoDanaJastip(jdb, order.id)) === 110_000, "dana ditahan 110000");

    // Idempotensi refund & kuota
    ok((await J.tandaiStokHabisAtauRefund(order.id, "uji stok habis", `refund-${order.id}`, "sistem")) === "batal", "refund satu tindakan");
    ok((await J.tandaiStokHabisAtauRefund(order.id, "uji stok habis", `refund-${order.id}`, "sistem")) === "sudah", "refund kedua idempoten");
    ok((await J.saldoDanaJastip(jdb, order.id)) === 0, "dana kembali seluruhnya");
    const root = await jdb.jastipOffer.findUniqueOrThrow({ where: { id: offer.id } });
    ok(root.kuota_terpakai === 0, "kuota dilepas saat refund");
    ok(profil.status === "aktif", "profil Jastiper uji aktif");
  } finally {
    await bersih();
  }
  console.log(gagal ? `\n${gagal} uji gagal.` : "\nSemua uji DB lulus.");
  if (gagal) process.exit(1);
}

main().catch((e) => { console.error("✗", e); process.exit(1); });
