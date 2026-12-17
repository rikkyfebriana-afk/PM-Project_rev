import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import {
  normalizeOrderBasis,
  orderBasisIsStale,
  type BoqOrderPackage,
  type BoqOrderAllocationSnapshot,
} from './order-basis';

export async function loadBoqOrderPackages(
  tx: Prisma.TransactionClient,
  projectId: string,
): Promise<BoqOrderPackage[]> {
  const rows = await tx.projectPackage.findMany({
    where: { projectId },
    select: { id: true, code: true, name: true, unit: true, quantity: true },
  });
  return rows.map((p) => ({ ...p, quantity: p.quantity.toFixed(4) }));
}
export function orderBasisWrite(row: {
  quantityBasis: string;
  orderAllocations?: BoqOrderAllocationSnapshot[] | null;
}) {
  return {
    quantityBasis: row.quantityBasis,
    orderAllocations:
      row.quantityBasis === 'PER_ORDER_UNIT'
        ? (row.orderAllocations as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
  };
}
export function orderBasisApprovalIssues(
  items: {
    itemNo: string;
    quantityBasis: string;
    orderAllocations: unknown;
    quantity: { toString(): string };
  }[],
  packages: BoqOrderPackage[],
) {
  return items.flatMap((item) => {
    if (orderBasisIsStale(item.quantityBasis, item.orderAllocations, packages))
      return [
        `Item ${item.itemNo}: jumlah/satuan pesanan berubah atau alokasi tidak valid. Buat revisi kebutuhan dan periksa sebelum approval.`,
      ];
    if (item.quantityBasis === 'TOTAL') return [];
    try {
      const basis = normalizeOrderBasis(
        item.quantityBasis,
        item.orderAllocations,
        packages,
      );
      return new Prisma.Decimal(item.quantity.toString()).eq(basis.quantity!)
        ? []
        : [
            `Item ${item.itemNo}: total kebutuhan tidak cocok dengan alokasi pesanan. Buat revisi kebutuhan.`,
          ];
    } catch {
      return [`Item ${item.itemNo}: alokasi pesanan tidak dapat diverifikasi.`];
    }
  });
}
