import { Prisma } from '../../generated/prisma/client.ts';
import {
  operationPhases,
  type OperationPhase,
} from '../operations/validation.ts';

const QtyDecimal = Prisma.Decimal.clone({ precision: 40 });
export type PackageQuantityRow = {
  phase: string;
  targetQty: string | null;
  actualQty: string | null;
  acceptedQty: string | null;
};
export function packageStageTotals(rows: PackageQuantityRow[]) {
  return operationPhases.map((phase) => {
    const selected = rows.filter((row) => row.phase === phase);
    return {
      phase,
      targetQty: selected
        .reduce((sum, row) => sum.plus(row.targetQty ?? 0), new QtyDecimal(0))
        .toFixed(4),
      actualQty: selected
        .reduce((sum, row) => sum.plus(row.actualQty ?? 0), new QtyDecimal(0))
        .toFixed(4),
      acceptedQty: selected
        .reduce((sum, row) => sum.plus(row.acceptedQty ?? 0), new QtyDecimal(0))
        .toFixed(4),
    };
  });
}
export function operationProgress(
  phase: string,
  targetQty: string,
  actualQty: string,
  acceptedQty: string,
) {
  const earned = new QtyDecimal(phase === 'DELIVERY' ? acceptedQty : actualQty),
    target = new QtyDecimal(targetQty);
  if (target.lte(0)) return '0.00';
  const progress = earned
    .div(target)
    .times(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return (
    earned.lt(target) && progress.gte(100) ? new QtyDecimal('99.99') : progress
  ).toFixed(2);
}
export function validatePackageQuantities(
  quantity: string,
  requiredPhases: readonly string[],
  rows: PackageQuantityRow[],
) {
  const totals = packageStageTotals(rows),
    byPhase = new Map(totals.map((row) => [row.phase, row]));
  const qty = (
    phase: OperationPhase,
    key: 'actualQty' | 'acceptedQty' = 'actualQty',
  ) => new QtyDecimal(byPhase.get(phase)?.[key] ?? 0);
  for (const row of totals)
    if (new QtyDecimal(row.targetQty).gt(quantity))
      throw new Error(
        `Total target batch ${row.phase} melebihi jumlah paket. Kurangi atau pecah batch dengan benar.`,
      );
  const check = (
    phase: OperationPhase,
    upstream: OperationPhase,
    key: 'actualQty' | 'acceptedQty' = 'actualQty',
  ) => {
    if (
      requiredPhases.includes(phase) &&
      requiredPhases.includes(upstream) &&
      qty(phase).gt(qty(upstream, key))
    )
      throw new Error(
        `Realisasi ${phase} melebihi ${upstream}${key === 'acceptedQty' ? ' yang sudah diterima' : ''}. Periksa urutan realisasi paket.`,
      );
  };
  check('FAT', 'PRODUCTION');
  if (requiredPhases.includes('FAT')) check('DELIVERY', 'FAT');
  else check('DELIVERY', 'PRODUCTION');
  check('INSTALLATION', 'DELIVERY', 'acceptedQty');
  if (requiredPhases.includes('INSTALLATION')) check('BAST', 'INSTALLATION');
  else if (
    requiredPhases.includes('DELIVERY') &&
    qty('BAST').gt(qty('DELIVERY', 'acceptedQty'))
  )
    throw new Error('Realisasi BAST melebihi jumlah Delivery yang diterima.');
  return totals;
}
