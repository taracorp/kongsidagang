// Aturan saldo ledger Dana Jastip — murni, bisa diuji tanpa DB.
// total masuk + tambahan − pengembalian − pengurangan − pencairan = dana ditahan.

import { JENIS_LEDGER } from "./aturan";

export const TANDA: Readonly<Record<string, 1 | 0 | -1>> = {
  [JENIS_LEDGER.masuk]: 1,
  [JENIS_LEDGER.tambahan]: 1,
  [JENIS_LEDGER.ditahan]: 0, // penanda audit, tidak mengubah total
  [JENIS_LEDGER.dikembalikan]: -1,
  [JENIS_LEDGER.dikurangi]: -1,
  [JENIS_LEDGER.dicairkan]: -1,
  [JENIS_LEDGER.biaya_layanan]: -1,
  [JENIS_LEDGER.biaya_transfer]: -1,
};

export function saldoDariLedger(rows: readonly { kind: string; amount: number }[]): number {
  return rows.reduce((n, r) => n + (TANDA[r.kind] ?? 0) * r.amount, 0);
}
