export type BoqOrderAllocationInput = {
  packageId: string;
  quantityPerUnit: string;
};
export type BoqOrderAllocationSnapshot = BoqOrderAllocationInput & {
  packageCode: string;
  packageName: string;
  packageUnit: string;
  orderQuantity: string;
};
export type BoqOrderPackage = {
  id: string;
  code: string;
  name: string;
  unit: string;
  quantity: string;
};
export class BoqOrderBasisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BoqOrderBasisError';
  }
}
const max = 999999999999999999n;
const scaled = (raw: unknown) => {
  if (typeof raw !== 'string' || !/^\d{1,14}(?:\.\d{1,4})?$/.test(raw.trim()))
    throw new BoqOrderBasisError(
      'Kuantitas pesanan dan kebutuhan per unit harus angka positif, maksimal 4 desimal.',
    );
  const [a, b = ''] = raw.trim().split('.'),
    value = BigInt(a) * 10000n + BigInt(b.padEnd(4, '0'));
  if (value <= 0n || value > max)
    throw new BoqOrderBasisError(
      'Kuantitas pesanan/per unit di luar batas penyimpanan.',
    );
  return value;
};
const decimal = (n: bigint) =>
  `${n / 10000n}.${String(n % 10000n).padStart(4, '0')}`;
const object = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new BoqOrderBasisError('Alokasi pesanan tidak valid.');
  return raw as Record<string, unknown>;
};
export function normalizeOrderBasis(
  basis: unknown,
  raw: unknown,
  packages: BoqOrderPackage[],
) {
  if (basis == null || basis === 'TOTAL') {
    if (raw != null && (!Array.isArray(raw) || raw.length))
      throw new BoqOrderBasisError(
        'BoQ total proyek tidak memakai alokasi pesanan.',
      );
    return {
      quantityBasis: 'TOTAL' as const,
      orderAllocations: [] as BoqOrderAllocationSnapshot[],
      quantity: null,
    };
  }
  if (basis !== 'PER_ORDER_UNIT')
    throw new BoqOrderBasisError('Dasar kuantitas BoQ tidak valid.');
  if (!Array.isArray(raw) || !raw.length || raw.length > 200)
    throw new BoqOrderBasisError(
      'Pilih 1–200 alokasi pesanan untuk kebutuhan per unit.',
    );
  const byId = new Map(packages.map((p) => [p.id, p])),
    seen = new Set<string>();
  let total = 0n;
  const orderAllocations = raw
    .map((value) => {
      const row = object(value),
        id = typeof row.packageId === 'string' ? row.packageId.trim() : '';
      const pkg = byId.get(id);
      if (!pkg)
        throw new BoqOrderBasisError(
          'Pesanan tidak ditemukan pada proyek ini. Muat ulang daftar pesanan.',
        );
      if (seen.has(id))
        throw new BoqOrderBasisError(
          'Pesanan yang sama tidak boleh dialokasikan dua kali pada satu item.',
        );
      seen.add(id);
      const perUnit = scaled(row.quantityPerUnit),
        order = scaled(pkg.quantity),
        product = perUnit * order;
      if (product % 10000n !== 0n)
        throw new BoqOrderBasisError(
          'Hasil perkalian kebutuhan melebihi 4 desimal. Sesuaikan jumlah atau kebutuhan per unit.',
        );
      total += product / 10000n;
      if (total > max)
        throw new BoqOrderBasisError(
          'Total kebutuhan material melampaui batas penyimpanan.',
        );
      return {
        packageId: pkg.id,
        packageCode: pkg.code,
        packageName: pkg.name,
        packageUnit: pkg.unit,
        orderQuantity: decimal(order),
        quantityPerUnit: decimal(perUnit),
      };
    })
    .sort((a, b) => a.packageId.localeCompare(b.packageId));
  return {
    quantityBasis: 'PER_ORDER_UNIT' as const,
    orderAllocations,
    quantity: decimal(total),
  };
}
export function readOrderAllocations(
  raw: unknown,
): BoqOrderAllocationSnapshot[] {
  if (raw == null) return [];
  if (!Array.isArray(raw) || !raw.length || raw.length > 200)
    throw new BoqOrderBasisError('Snapshot alokasi pesanan tidak valid.');
  const seen = new Set<string>();
  return raw
    .map((value) => {
      const row = object(value);
      for (const key of [
        'packageId',
        'packageCode',
        'packageName',
        'packageUnit',
      ])
        if (typeof row[key] !== 'string' || !row[key])
          throw new BoqOrderBasisError(
            'Identitas snapshot pesanan tidak lengkap.',
          );
      const id = row.packageId as string;
      if (seen.has(id))
        throw new BoqOrderBasisError('Snapshot pesanan duplikat.');
      seen.add(id);
      return {
        packageId: id,
        packageCode: row.packageCode as string,
        packageName: row.packageName as string,
        packageUnit: row.packageUnit as string,
        orderQuantity: decimal(scaled(row.orderQuantity)),
        quantityPerUnit: decimal(scaled(row.quantityPerUnit)),
      };
    })
    .sort((a, b) => a.packageId.localeCompare(b.packageId));
}
export function orderBasisIsStale(
  basis: string,
  raw: unknown,
  packages: BoqOrderPackage[],
) {
  if (basis === 'TOTAL') return raw != null;
  if (basis !== 'PER_ORDER_UNIT') return true;
  try {
    const snapshots = readOrderAllocations(raw);
    if (!snapshots.length) return true;
    const byId = new Map(packages.map((p) => [p.id, p]));
    return snapshots.some((row) => {
      const pkg = byId.get(row.packageId);
      return (
        !pkg ||
        decimal(scaled(pkg.quantity)) !== row.orderQuantity ||
        pkg.unit.toLocaleUpperCase('en-US') !==
          row.packageUnit.toLocaleUpperCase('en-US')
      );
    });
  } catch {
    return true;
  }
}
