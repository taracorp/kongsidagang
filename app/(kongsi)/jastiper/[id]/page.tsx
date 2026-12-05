import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { getStaffSession, isAdminUp } from "@/lib/roles";
import { detailPenawaran, detailPesanan, rincianPenawaran } from "@/lib/queries-jastiper";
import { METODE_INTENT } from "@/lib/domain/jastiper/payment-intent";
import { AmbilSlot } from "@/components/jastiper/AmbilSlot";
import { BayarPesanan } from "@/components/jastiper/BayarPesanan";
import { AjukanBatal } from "@/components/jastiper/AjukanBatal";

export const dynamic = "force-dynamic";
const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const kartu = "rounded border-2 border-kongsi-ink bg-kongsi-parchment p-4 shadow-hard";

export default async function DetailJastiperPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  const penawaran = await detailPenawaran(id, user?.id);
  if (penawaran) {
    const biaya = await rincianPenawaran(id, user?.id);
    if (!biaya) notFound();
    return (
      <main className="mx-auto w-full max-w-[640px] space-y-5 px-5 py-8">
        <Link href="/jastiper" className="text-sm font-bold text-kongsi-grenadine underline">← Semua penawaran</Link>
        <header>
          <p className="text-xs font-bold uppercase text-kongsi-grenadine">{penawaran.jenis === "request_jastip" ? "Jawaban Minta Titip" : "Open Jastip"}</p>
          <h1 className="mt-1 font-fraunces text-3xl font-black text-kongsi-indigo">{penawaran.judul}</h1>
          <p className="mt-2 text-sm text-kongsi-ink-soft">{penawaran.lokasi || "Lokasi akan diinformasikan mitra"}</p>
        </header>
        {penawaran.foto_url.startsWith("/uploads/jastiper/penawaran/") && <Image src={penawaran.foto_url} alt={`Foto ${penawaran.judul}`} width={640} height={420} unoptimized className="w-full rounded border-2 border-kongsi-ink object-cover shadow-hard" />}
        <section className={kartu}>
          <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Rincian harga</h2>
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between gap-3"><dt>Harga barang</dt><dd>{rupiah(biaya.harga_barang)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Jasa Jastiper</dt><dd>{rupiah(biaya.jasa_jastiper)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Ongkir</dt><dd>{rupiah(biaya.ongkir)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Biaya Layanan</dt><dd>{rupiah(biaya.biaya_layanan)}</dd></div>
            <div className="mt-2 flex justify-between gap-3 border-t-2 border-kongsi-ink pt-2 font-bold"><dt>Dana Jastip</dt><dd>{rupiah(biaya.total)}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-kongsi-ink-soft">Biaya pembayaran DOKU dihitung sesuai metode yang dipilih saat checkout.</p>
        </section>
        <section className={kartu}>
          <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Kuota dan tenggat</h2>
          <p className="mt-2 text-sm">Sisa {penawaran.sisa_kuota} dari {penawaran.kuota} slot</p>
          <p className="text-sm">Tutup slot: {new Date(penawaran.tenggat_slot).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>
        </section>
        {penawaran.sisa_kuota > 0 && <AmbilSlot offerId={id} />}
      </main>
    );
  }

  if (!user) notFound();
  const staff = await getStaffSession();
  const pesanan = await detailPesanan(id, user.id, isAdminUp(staff.role));
  if (!pesanan) notFound();
  const jenis = pesanan.status === "menunggu_persetujuan_harga" ? "tambahan" : "pokok";
  const perluBayar = pesanan.peran_user === "pemesan" && !pesanan.refund && (pesanan.status === "menunggu_pembayaran" ||
    (pesanan.status === "menunggu_persetujuan_harga" && pesanan.setuju_harga_at));
  // Checkpoint publik: jalur Checkout DOKU produksi masih ditolak guard
  // (refund/pencairan uang nyata belum terverifikasi). Jangan tampilkan tombol bayar.
  const pembayaranTerbuka = process.env.NODE_ENV !== "production";

  return (
    <main className="mx-auto w-full max-w-[640px] space-y-5 px-5 py-8">
      <Link href="/jastiper" className="text-sm font-bold text-kongsi-grenadine underline">← Jastiper</Link>
      <header>
        <p className="text-xs font-bold uppercase text-kongsi-grenadine">Pesanan {pesanan.invoice}</p>
        <h1 className="mt-1 font-fraunces text-3xl font-black text-kongsi-indigo">{pesanan.penawaran?.judul || "Pesanan Jastip"}</h1>
        <p className="mt-2 text-sm text-kongsi-ink-soft">Status: {pesanan.status.replaceAll("_", " ")}</p>
      </header>
      <section className={kartu}>
        <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Dana pesanan</h2>
        <p className="mt-2 text-sm">Tagihan barang, jasa, ongkir, dan Biaya Layanan: <strong>{rupiah(pesanan.total_dana)}</strong></p>
        <p className="text-sm">Dana ditahan: <strong>{rupiah(pesanan.dana_ditahan)}</strong></p>
        <p className="text-sm">Status pencairan: {pesanan.payout_status}</p>
      </section>
      {pesanan.refund && <section className={kartu}>
        <h2 className="font-fraunces text-xl font-black text-kongsi-indigo">Pengembalian dana diajukan</h2>
        <p className="mt-2 text-sm">Dana Rp {pesanan.refund.nominal_dana.toLocaleString("id-ID")} masih ditahan. Pengembalian menunggu verifikasi penyedia pembayaran; belum tercatat sebagai dana yang diterima.</p>
      </section>}
      {pesanan.peran_user === "pemesan" && !pesanan.refund &&
        ["menunggu_pembayaran", "menunggu_pembelian", "menunggu_persetujuan_harga"].includes(pesanan.status) &&
        <AjukanBatal orderId={id} />}
      {perluBayar && pembayaranTerbuka && <section className={kartu}>
        <h2 className="mb-3 font-fraunces text-xl font-black text-kongsi-indigo">Pembayaran {jenis === "tambahan" ? "tambahan" : "pesanan"}</h2>
        <BayarPesanan orderId={id} jenis={jenis} metode={METODE_INTENT.map((m) => ({ kode: m.kode, label: m.nama }))} />
      </section>}
      {perluBayar && !pembayaranTerbuka && <section className={kartu}>
        <h2 className="mb-2 font-fraunces text-xl font-black text-kongsi-indigo">Pembayaran belum dibuka</h2>
        <p className="text-sm text-kongsi-ink-soft">
          Checkpoint publik Jastiper belum menerima pembayaran. Dana Jastip tidak dapat dibayar
          sampai pengembalian dana dan pencairan uang nyata terverifikasi. Tidak ada transaksi
          uang nyata yang tercatat dari halaman ini.
        </p>
      </section>}
      {pesanan.peran_user === "jastiper" && pesanan.status === "sedang_membeli" && <Link href={`/jastiper/${id}/bukti`} className="block rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-3 text-center text-sm font-bold text-kongsi-parchment shadow-hard">Unggah Bukti Beli</Link>}
      {pesanan.peran_user !== "admin" && pesanan.status === "menunggu_serah_terima" && <Link href={`/jastiper/${id}/serah-terima`} className="block rounded border-2 border-kongsi-ink bg-kongsi-grenadine px-4 py-3 text-center text-sm font-bold text-kongsi-parchment shadow-hard">Serah terima</Link>}
      {pesanan.sengketa && <p className="rounded border-2 border-kongsi-ink bg-kongsi-beeswax p-3 text-sm">Sengketa terbuka. Pencairan ditahan sampai keputusan Admin Sengketa.</p>}
    </main>
  );
}
