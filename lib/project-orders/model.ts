import type { ProjectOrderQuantityRow } from './types.ts';

const SCALE = 10000n;
export const maxProjectOrderQuantity = '99999999999999.9999';

export class ProjectOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectOrderError';
  }
}

/** Quantities stay exact even above JavaScript's safe integer precision. */
export function projectOrderQuantityUnits(value: string) {
  if (!/^\d{1,14}(?:\.\d{1,4})?$/.test(value))
    throw new ProjectOrderError(
      'Jumlah pesanan tidak valid. Gunakan maksimal empat desimal.',
    );
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(4, '0'));
}

export function projectOrderQuantityDecimal(value: bigint) {
  if (value < 0n) throw new ProjectOrderError('Jumlah tidak boleh negatif.');
  return `${value / SCALE}.${String(value % SCALE).padStart(4, '0')}`;
}

export function formatOrderQuantity(value: string): string {
  const quantity = projectOrderQuantityUnits(value);
  const fraction = String(quantity % SCALE)
    .padStart(4, '0')
    .replace(/0+$/, '');
  return `${(quantity / SCALE).toLocaleString('id-ID')}${fraction ? `,${fraction}` : ''}`;
}

/** A unit is done only after every required phase has realized that quantity. */
export function projectOrderProgress(
  quantity: string,
  requiredPhases: readonly string[],
  rows: readonly ProjectOrderQuantityRow[],
): { completedQty: string | null; remainingQty: string | null } {
  const ordered = projectOrderQuantityUnits(quantity);
  if (!rows.length || !requiredPhases.length)
    return { completedQty: null, remainingQty: null };
  const earnedByPhase = new Map<string, bigint>();
  for (const row of rows) {
    if (!row.phase || !requiredPhases.includes(row.phase)) continue;
    const value = row.phase === 'DELIVERY' ? row.acceptedQty : row.actualQty;
    const earned = projectOrderQuantityUnits(value ?? '0');
    earnedByPhase.set(row.phase, (earnedByPhase.get(row.phase) ?? 0n) + earned);
  }
  const complete = requiredPhases.reduce((minimum, phase) => {
    const earned = earnedByPhase.get(phase) ?? 0n;
    return earned < minimum ? earned : minimum;
  }, ordered);
  return {
    completedQty: projectOrderQuantityDecimal(complete),
    remainingQty: projectOrderQuantityDecimal(ordered - complete),
  };
}
