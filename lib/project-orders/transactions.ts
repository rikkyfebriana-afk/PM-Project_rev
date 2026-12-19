import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { hasFullAccess } from '@/lib/auth/roles';
import type { CurrentUser } from '@/lib/auth/session';
import { lockEditableProject } from '@/lib/operations/transaction';
import { validatePackageQuantities } from '@/lib/project-hub/model';
import { prisma } from '@/lib/prisma';
import { ProjectOrderError } from './model';
import { projectOrderSchema, type ProjectOrderInput } from './validation';

/** Only reference identifiers are read; prices and internal notes never leave this helper. */
export async function referencedOrderIds(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  projectId: string | readonly string[],
): Promise<Set<string>> {
  const ids = typeof projectId === 'string' ? [projectId] : [...projectId];
  if (!ids.length) return new Set();
  const rows = await tx.$queryRaw<{ packageId: string }[]>(Prisma.sql`
    SELECT DISTINCT allocation.value->>'packageId' AS "packageId"
    FROM "BoqItem" item
    JOIN "Boq" boq ON boq.id = item."boqId"
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(item."orderAllocations") = 'array'
        THEN item."orderAllocations" ELSE '[]'::jsonb END
    ) AS allocation(value)
    WHERE boq."projectId" IN (${Prisma.join(ids)})
      AND item."quantityBasis" = 'PER_ORDER_UNIT'
      AND jsonb_typeof(allocation.value) = 'object'
      AND jsonb_typeof(allocation.value->'packageId') = 'string'
  `);
  return new Set(rows.map((row) => row.packageId));
}

const nextVersion = (value: Date) =>
  new Date(Math.max(Date.now(), value.getTime() + 1));
const metadata = (row: {
  code: string;
  name: string;
  quantity: Prisma.Decimal;
  unit: string;
  siteId: string | null;
}) => ({
  code: row.code,
  name: row.name,
  quantity: row.quantity.toFixed(4),
  unit: row.unit,
  siteId: row.siteId,
});

export async function saveProjectOrderTransaction(
  actor: CurrentUser,
  input: ProjectOrderInput,
) {
  if (!hasFullAccess(actor.role))
    throw new ProjectOrderError(
      'Hanya Admin atau Project Manager yang dapat mengubah pesanan.',
    );
  const parsed = projectOrderSchema.safeParse(input);
  if (!parsed.success)
    throw new ProjectOrderError(
      'Data pesanan tidak valid. Periksa jumlah, satuan, dan versi formulir.',
    );
  input = parsed.data;
  return prisma.$transaction(
    async (tx) => {
      const project = await lockEditableProject(tx, input.projectId, actor);
      if (project.status === 'CANCELLED')
        throw new ProjectOrderError(
          'Buka kembali proyek yang dibatalkan sebelum memperbarui pesanan.',
        );
      const current = input.id
        ? await tx.projectPackage.findFirst({
            where: { id: input.id, projectId: project.id },
          })
        : null;
      if (input.id && !current)
        throw new ProjectOrderError(
          'Pesanan tidak ditemukan pada proyek ini. Muat ulang halaman.',
        );
      const fields = {
        code: input.code,
        name: input.name,
        quantity: new Prisma.Decimal(input.quantity),
        unit: input.unit,
        siteId: input.siteId || null,
      };
      const duplicate = await tx.projectPackage.findUnique({
        where: { projectId_code: { projectId: project.id, code: fields.code } },
      });
      const sameMetadata = (row: NonNullable<typeof current>) =>
        JSON.stringify(metadata(row)) === JSON.stringify(metadata(fields));
      // A retry or an unchanged edit is harmless even after the first save touched the project version.
      if (
        (!input.id && duplicate && sameMetadata(duplicate)) ||
        (current && sameMetadata(current))
      )
        return {
          duplicate: true,
          id: current?.id ?? duplicate!.id,
          requiresBoqReview: false,
          closedMetadata: project.status === 'CLOSED',
        };
      if (project.updatedAt.toISOString() !== input.projectUpdatedAt)
        throw new ProjectOrderError(
          'Proyek sudah berubah. Muat ulang halaman sebelum menyimpan rincian pesanan.',
        );
      if (current && current.updatedAt.toISOString() !== input.updatedAt)
        throw new ProjectOrderError(
          'Pesanan sudah berubah. Muat ulang halaman sebelum menyimpan.',
        );
      if (duplicate && duplicate.id !== current?.id)
        throw new ProjectOrderError(
          'Kode pesanan sudah digunakan pada proyek ini. Pilih kode lain.',
        );
      if (
        fields.siteId &&
        !(await tx.projectSite.findFirst({
          where: { id: fields.siteId, projectId: project.id },
          select: { id: true },
        }))
      )
        throw new ProjectOrderError(
          'Site harus berasal dari proyek yang sama.',
        );
      const scopeChanged =
        !current ||
        !current.quantity.eq(fields.quantity) ||
        current.unit !== fields.unit;
      if (
        project.status === 'CLOSED' &&
        scopeChanged &&
        (await tx.milestone.count({
          where: { projectId: project.id, packageId: { not: null } },
        })) > 0
      )
        throw new ProjectOrderError(
          'Buka kembali proyek sebelum mengubah jumlah/satuan atau menambah pesanan yang terkait pekerjaan operasional.',
        );
      const references = current
        ? await referencedOrderIds(tx, project.id)
        : new Set<string>();
      const operations = current
        ? await tx.milestone.findMany({
            where: { packageId: current.id, projectId: project.id },
            select: {
              phase: true,
              targetQty: true,
              actualQty: true,
              acceptedQty: true,
            },
          })
        : [];
      if (
        current &&
        current.unit !== fields.unit &&
        (operations.length > 0 || references.has(current.id))
      )
        throw new ProjectOrderError(
          'Satuan dikunci karena pesanan sudah digunakan pada pekerjaan atau BoQ. Buat pesanan terpisah untuk satuan lain.',
        );
      if (current)
        validatePackageQuantities(
          input.quantity,
          current.requiredPhases,
          operations.map((row) => ({
            phase: row.phase ?? '',
            targetQty: row.targetQty?.toFixed(4) ?? null,
            actualQty: row.actualQty?.toFixed(4) ?? null,
            acceptedQty: row.acceptedQty?.toFixed(4) ?? null,
          })),
        );
      const requiresBoqReview = Boolean(
        current &&
        references.has(current.id) &&
        !current.quantity.eq(fields.quantity),
      );
      const saved = current
        ? await tx.projectPackage.update({
            where: { id: current.id },
            data: { ...fields, updatedAt: nextVersion(current.updatedAt) },
          })
        : await tx.projectPackage.create({
            data: {
              ...fields,
              projectId: project.id,
              template: 'INSTALLATION',
              requiredPhases: [
                'PRODUCTION',
                'FAT',
                'DELIVERY',
                'INSTALLATION',
                'BAST',
              ],
            },
          });
      await tx.project.update({
        where: { id: project.id },
        data: { updatedAt: nextVersion(project.updatedAt) },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          projectId: project.id,
          entityType: 'ProjectPackage',
          entityId: saved.id,
          action: current ? 'PROJECT_ORDER_UPDATED' : 'PROJECT_ORDER_CREATED',
          metadata: {
            before: current ? metadata(current) : null,
            after: metadata(saved),
            requiresBoqReview,
            closedMetadata: project.status === 'CLOSED',
          },
        },
      });
      return {
        duplicate: false,
        id: saved.id,
        requiresBoqReview,
        closedMetadata: project.status === 'CLOSED',
      };
    },
    { timeout: 20000, maxWait: 10000 },
  );
}
