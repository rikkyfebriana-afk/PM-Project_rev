import 'server-only';

import { createHash } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import type { CurrentUser } from '@/lib/auth/session';
import { hasFullAccess } from '@/lib/auth/roles';
import { dateOnlyInTimeZone } from '@/lib/business-date';
import { prisma } from '@/lib/prisma';
import { lockEditableProject } from '@/lib/operations/transaction';
import { summarizeTasks, validatePlan } from '@/lib/time-plan/model';
import { serializeTask } from '@/lib/time-plan/serialize';
import { referencedOrderIds } from '@/lib/project-orders/transactions';
import {
  operationProgress,
  packageStageTotals,
  validatePackageQuantities,
} from './model';
import {
  ProjectHubError,
  type ProjectSiteInput,
  type ProjectPackageInput,
  type PackageOperationInput,
} from './validation';

const options = { timeout: 20000, maxWait: 10000 };
const date = (value: string) =>
  value ? new Date(`${value}T00:00:00.000Z`) : null;
const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? '';
const nextVersion = (value: Date) =>
  new Date(Math.max(Date.now(), value.getTime() + 1));
const today = () =>
  dateOnlyInTimeZone(new Date(), process.env.APP_TIME_ZONE || 'Asia/Jakarta')
    .toISOString()
    .slice(0, 10);
const quantityRow = (row: {
  phase: string | null;
  targetQty: Prisma.Decimal | null;
  actualQty: Prisma.Decimal | null;
  acceptedQty: Prisma.Decimal | null;
}) => ({
  phase: row.phase ?? '',
  targetQty: row.targetQty?.toFixed(4) ?? null,
  actualQty: row.actualQty?.toFixed(4) ?? null,
  acceptedQty: row.acceptedQty?.toFixed(4) ?? null,
});

function assertManager(actor: CurrentUser) {
  if (!hasFullAccess(actor.role))
    throw new ProjectHubError(
      'Hanya Admin atau Project Manager yang dapat mengubah rincian proyek.',
    );
}
async function editable(
  tx: Prisma.TransactionClient,
  projectId: string,
  actor: CurrentUser,
) {
  assertManager(actor);
  const project = await lockEditableProject(tx, projectId, actor);
  if (['CLOSED', 'CANCELLED'].includes(project.status))
    throw new ProjectHubError(
      'Buka kembali proyek sebelum memperbarui site, paket, atau realisasi pekerjaan.',
    );
  return project;
}
function version(
  current: { updatedAt: Date } | null,
  input: { id: string; updatedAt: string },
  label: string,
) {
  if (
    input.id &&
    (!current || current.updatedAt.toISOString() !== input.updatedAt)
  )
    throw new ProjectHubError(
      `${label} sudah berubah atau tidak ditemukan. Muat ulang halaman sebelum menyimpan.`,
    );
}
async function touchProject(
  tx: Prisma.TransactionClient,
  id: string,
  updatedAt: Date,
) {
  await tx.project.update({
    where: { id },
    data: { updatedAt: nextVersion(updatedAt) },
  });
}
function cleanJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
function siteSnapshot(row: {
  code: string;
  name: string;
  address: string;
  responsible: string;
  notes: string;
}) {
  return {
    code: row.code,
    name: row.name,
    address: row.address,
    responsible: row.responsible,
    notes: row.notes,
  };
}
function packageSnapshot(row: {
  code: string;
  name: string;
  siteId: string | null;
  unit: string;
  quantity: Prisma.Decimal;
  serialNumbers: string;
  responsible: string;
  template: string;
  requiredPhases: string[];
  plannedStart: Date | null;
  plannedFinish: Date | null;
  notes: string;
}) {
  return {
    ...row,
    quantity: row.quantity.toFixed(4),
    plannedStart: day(row.plannedStart),
    plannedFinish: day(row.plannedFinish),
  };
}

export async function saveProjectSiteTransaction(
  actor: CurrentUser,
  input: ProjectSiteInput,
) {
  assertManager(actor);
  return prisma.$transaction(async (tx) => {
    const project = await editable(tx, input.projectId, actor);
    const current = input.id
      ? await tx.projectSite.findFirst({
          where: { id: input.id, projectId: input.projectId },
        })
      : null;
    version(current, input, 'Site');
    const duplicate = await tx.projectSite.findUnique({
      where: {
        projectId_code: { projectId: input.projectId, code: input.code },
      },
    });
    const fields = siteSnapshot(input);
    if (!input.id && duplicate) {
      if (JSON.stringify(siteSnapshot(duplicate)) === JSON.stringify(fields))
        return { duplicate: true, id: duplicate.id };
      throw new ProjectHubError(
        'Kode site sudah digunakan pada proyek ini. Pilih kode lain.',
      );
    }
    if (duplicate && duplicate.id !== input.id)
      throw new ProjectHubError('Kode site sudah digunakan pada proyek ini.');
    const row = current
      ? await tx.projectSite.update({
          where: { id: current.id },
          data: { ...fields, updatedAt: nextVersion(current.updatedAt) },
        })
      : await tx.projectSite.create({
          data: { ...fields, projectId: project.id },
        });
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        projectId: project.id,
        entityType: 'ProjectSite',
        entityId: row.id,
        action: current ? 'PROJECT_SITE_UPDATED' : 'PROJECT_SITE_CREATED',
        metadata: cleanJson({
          before: current ? siteSnapshot(current) : null,
          after: fields,
        }),
      },
    });
    await touchProject(tx, project.id, project.updatedAt);
    return { duplicate: false, id: row.id };
  }, options);
}

export async function saveProjectPackageTransaction(
  actor: CurrentUser,
  input: ProjectPackageInput,
) {
  assertManager(actor);
  return prisma.$transaction(async (tx) => {
    const project = await editable(tx, input.projectId, actor);
    const current = input.id
      ? await tx.projectPackage.findFirst({
          where: { id: input.id, projectId: project.id },
        })
      : null;
    version(current, input, 'Paket');
    if (
      input.siteId &&
      !(await tx.projectSite.findFirst({
        where: { id: input.siteId, projectId: project.id },
        select: { id: true },
      }))
    )
      throw new ProjectHubError('Site harus berasal dari proyek yang sama.');
    const fields = {
      code: input.code,
      name: input.name,
      siteId: input.siteId || null,
      unit: input.unit,
      quantity: new Prisma.Decimal(input.quantity),
      serialNumbers: input.serialNumbers,
      responsible: input.responsible,
      template: input.template,
      requiredPhases: input.requiredPhases,
      plannedStart: date(input.plannedStart),
      plannedFinish: date(input.plannedFinish),
      notes: input.notes,
    };
    const duplicate = await tx.projectPackage.findUnique({
      where: { projectId_code: { projectId: project.id, code: input.code } },
    });
    if (!input.id && duplicate) {
      const existing = packageSnapshot(duplicate);
      const proposed = packageSnapshot(fields);
      const matching = Object.keys(proposed).every(
        (key) =>
          JSON.stringify(existing[key as keyof typeof existing]) ===
          JSON.stringify(proposed[key as keyof typeof proposed]),
      );
      if (matching) return { duplicate: true, id: duplicate.id };
      throw new ProjectHubError('Kode paket sudah digunakan pada proyek ini.');
    }
    if (duplicate && duplicate.id !== input.id)
      throw new ProjectHubError('Kode paket sudah digunakan pada proyek ini.');
    if (current) {
      if (
        current.unit !== fields.unit &&
        (await referencedOrderIds(tx, project.id)).has(current.id)
      )
        throw new ProjectHubError(
          'Satuan dikunci karena paket sudah menjadi dasar BoQ. Buat pesanan terpisah untuk satuan lain.',
        );
      const rows = await tx.milestone.findMany({
        where: { packageId: current.id, projectId: project.id },
      });
      if (
        rows.length &&
        (current.unit !== fields.unit ||
          current.template !== fields.template ||
          JSON.stringify(current.requiredPhases) !==
            JSON.stringify(fields.requiredPhases))
      )
        throw new ProjectHubError(
          'Satuan, template, dan tahap paket dikunci setelah batch dibuat. Buat paket terpisah untuk lingkup yang berbeda.',
        );
      validatePackageQuantities(
        input.quantity,
        input.requiredPhases,
        rows.map(quantityRow),
      );
    }
    const row = current
      ? await tx.projectPackage.update({
          where: { id: current.id },
          data: { ...fields, updatedAt: nextVersion(current.updatedAt) },
        })
      : await tx.projectPackage.create({
          data: { ...fields, projectId: project.id },
        });
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        projectId: project.id,
        entityType: 'ProjectPackage',
        entityId: row.id,
        action: current ? 'PROJECT_PACKAGE_UPDATED' : 'PROJECT_PACKAGE_CREATED',
        metadata: cleanJson({
          before: current ? packageSnapshot(current) : null,
          after: packageSnapshot(fields),
        }),
      },
    });
    await touchProject(tx, project.id, project.updatedAt);
    return { duplicate: false, id: row.id };
  }, options);
}

export async function getProjectCloseReadiness(
  tx: Prisma.TransactionClient,
  projectId: string,
) {
  const packages = await tx.projectPackage.findMany({
    where: { projectId },
    select: { id: true, quantity: true, requiredPhases: true },
  });
  const [rows, openActions] = await Promise.all([
    tx.milestone.findMany({
      where: { projectId },
      select: {
        id: true,
        packageId: true,
        phase: true,
        targetQty: true,
        actualQty: true,
        acceptedQty: true,
        status: true,
        referenceNo: true,
        documents: {
          where: { status: 'READY', deletedAt: null, projectId },
          select: { category: true },
        },
      },
    }),
    tx.actionItem.count({ where: { projectId, status: { not: 'RESOLVED' } } }),
  ]);
  // Legacy projects still have milestones and punch lists even without packages.
  // Only an empty legacy project falls back to the master project's close checks.
  if (!packages.length && !rows.length && !openActions)
    return {
      ready: false,
      checked: false,
      reasons: [
        'Belum ada paket terstruktur; gunakan pemeriksaan penutupan proyek yang sudah berlaku.',
      ],
    };
  const reasons: string[] = [];
  for (const pack of packages) {
    const totals = packageStageTotals(
      rows.filter((row) => row.packageId === pack.id).map(quantityRow),
    );
    for (const phase of pack.requiredPhases) {
      const total = totals.find((row) => row.phase === phase);
      const amount =
        phase === 'DELIVERY' ? total?.acceptedQty : total?.actualQty;
      if (!amount || new Prisma.Decimal(amount).lt(pack.quantity))
        reasons.push(
          `Masih ada jumlah paket yang belum menyelesaikan ${phase}.`,
        );
    }
  }
  if (rows.some((row) => row.status !== 'COMPLETED'))
    reasons.push('Masih ada milestone atau batch yang belum selesai.');
  if (openActions)
    reasons.push(`${openActions} temuan atau tindak lanjut belum ditutup.`);
  const proofCategory = (phase: string | null) =>
    phase === 'FAT'
      ? 'FAT'
      : phase === 'DELIVERY'
        ? 'DELIVERY_ORDER'
        : phase === 'BAST'
          ? 'BAST'
          : null;
  if (
    rows.some((row) => {
      const category = proofCategory(row.phase);
      return (
        row.status === 'COMPLETED' &&
        category &&
        (!row.referenceNo?.trim() ||
          !row.documents.some((doc) => doc.category === category))
      );
    })
  )
    reasons.push(
      'Laporan FAT, DO, atau BAST beserta nomor referensinya belum lengkap.',
    );
  return {
    ready: reasons.length === 0,
    checked: true,
    reasons: [...new Set(reasons)],
  };
}

export async function assertProjectReadyToClose(
  tx: Prisma.TransactionClient,
  projectId: string,
) {
  const readiness = await getProjectCloseReadiness(tx, projectId);
  if (readiness.checked && !readiness.ready)
    throw new ProjectHubError(
      `Proyek belum dapat ditutup. ${readiness.reasons.join(' ')}`,
    );
}

export async function savePackageOperationTransaction(
  actor: CurrentUser,
  input: PackageOperationInput,
) {
  assertManager(actor);
  const {
    id: ignoredId,
    updatedAt: ignoredVersion,
    requestId: ignoredRequest,
    progressPct: ignoredProgress,
    ...payload
  } = input;
  void ignoredId;
  void ignoredVersion;
  void ignoredRequest;
  void ignoredProgress;
  const hash = createHash('sha256')
    .update(JSON.stringify({ actorId: actor.id, input: payload }))
    .digest('hex');
  return prisma.$transaction(async (tx) => {
    const project = await editable(tx, input.projectId, actor);
    if (!input.id) {
      const prior = await tx.milestone.findUnique({
        where: { requestId: input.requestId },
        select: { id: true, payloadHash: true },
      });
      if (prior) {
        if (prior.payloadHash !== hash)
          throw new ProjectHubError(
            'Nomor permintaan sudah digunakan untuk batch berbeda. Tutup lalu buka formulir kembali.',
          );
        return { duplicate: true, id: prior.id };
      }
    }
    const pack = await tx.projectPackage.findFirst({
      where: { id: input.packageId, projectId: project.id },
    });
    if (!pack || !pack.requiredPhases.includes(input.phase))
      throw new ProjectHubError(
        'Paket atau tahap tidak tersedia pada proyek ini.',
      );
    const current = input.id
      ? await tx.milestone.findFirst({
          where: { id: input.id, projectId: project.id },
        })
      : null;
    version(current, input, 'Batch');
    if (
      current &&
      (current.packageId !== pack.id || current.phase !== input.phase)
    )
      throw new ProjectHubError(
        'Paket dan tahap batch yang sudah tersimpan tidak dapat dipindahkan.',
      );
    if (current && !current.packageId)
      throw new ProjectHubError(
        'Gunakan formulir milestone lama untuk mengubah catatan tanpa paket.',
      );
    if (input.actualStart > today() || input.actualFinish > today())
      throw new ProjectHubError(
        'Tanggal aktual tidak boleh berada di masa depan.',
      );
    const changedDownward =
      current &&
      ((current.actualQty?.gt(input.actualQty) ?? false) ||
        (current.acceptedQty?.gt(input.acceptedQty) ?? false) ||
        (current.status === 'COMPLETED' && input.status !== 'COMPLETED'));
    if (changedDownward && input.reopenReason.trim().length < 3)
      throw new ProjectHubError(
        'Isi alasan pembukaan kembali atau pengurangan realisasi.',
      );
    if (
      current &&
      current.planTaskId !== (input.planTaskId || null) &&
      ((current.actualQty?.gt(0) ?? false) ||
        (current.acceptedQty?.gt(0) ?? false))
    )
      throw new ProjectHubError(
        'Hubungan Time Plan dikunci setelah realisasi dimulai.',
      );
    const rows = await tx.milestone.findMany({
      where: { projectId: project.id, packageId: pack.id },
    });
    validatePackageQuantities(pack.quantity.toFixed(4), pack.requiredPhases, [
      ...rows.filter((row) => row.id !== input.id).map(quantityRow),
      {
        phase: input.phase,
        targetQty: input.targetQty,
        actualQty: input.actualQty,
        acceptedQty: input.acceptedQty,
      },
    ]);
    const hasRealization = new Prisma.Decimal(input.actualQty).gt(0);
    const open = current
      ? await tx.actionItem.count({
          where: {
            milestoneId: current.id,
            projectId: project.id,
            status: { not: 'RESOLVED' },
          },
        })
      : 0;
    if (
      open &&
      (input.status === 'COMPLETED' ||
        (['FAT', 'BAST'].includes(input.phase) && hasRealization))
    )
      throw new ProjectHubError(
        'Selesaikan seluruh temuan atau punch list batch sebelum mencatat lulus FAT, serah terima, atau penyelesaian.',
      );
    const category =
      input.phase === 'FAT'
        ? 'FAT'
        : input.phase === 'DELIVERY'
          ? 'DELIVERY_ORDER'
          : input.phase === 'BAST'
            ? 'BAST'
            : null;
    if (category && hasRealization) {
      const proof = current
        ? await tx.document.count({
            where: {
              milestoneId: current.id,
              projectId: project.id,
              category,
              status: 'READY',
              deletedAt: null,
            },
          })
        : 0;
      if (!proof || !input.referenceNo.trim())
        throw new ProjectHubError(
          'Simpan draft dengan realisasi 0 terlebih dahulu, unggah laporan pendukung, lalu isi nomor referensi sebelum mencatat realisasi FAT, Delivery, atau BAST.',
        );
    }
    const progressPct = operationProgress(
      input.phase,
      input.targetQty,
      input.actualQty,
      input.acceptedQty,
    );
    let linkedTask = null;
    if (input.planTaskId) {
      linkedTask = await tx.planTask.findFirst({
        where: {
          id: input.planTaskId,
          projectId: project.id,
          archivedAt: null,
        },
      });
      if (!linkedTask || linkedTask.phase !== input.phase)
        throw new ProjectHubError(
          'Pekerjaan Time Plan harus aktif, berasal dari proyek yang sama, dan memiliki tahap yang sesuai.',
        );
      if (
        current?.planTaskId !== linkedTask.id &&
        (linkedTask.progressPct.gt(0) ||
          linkedTask.actualStart !== null ||
          linkedTask.actualFinish !== null) &&
        (!linkedTask.progressPct.eq(progressPct) ||
          day(linkedTask.actualStart) !== input.actualStart ||
          day(linkedTask.actualFinish) !== input.actualFinish)
      )
        throw new ProjectHubError(
          'Realisasi Time Plan yang sudah berjalan harus sesuai dengan batch sebelum dihubungkan. Periksa progress dan tanggal aktual.',
        );
      const assigned = await tx.milestone.findFirst({
        where: {
          projectId: project.id,
          planTaskId: linkedTask.id,
          ...(current ? { id: { not: current.id } } : {}),
        },
        select: { id: true },
      });
      if (assigned)
        throw new ProjectHubError(
          'Pekerjaan Time Plan ini sudah terhubung ke batch lain.',
        );
    }
    const fields = {
      projectId: project.id,
      packageId: pack.id,
      phase: input.phase,
      title: input.title,
      plannedDate: date(input.plannedDate)!,
      plannedStart: date(input.plannedStart),
      actualStart: date(input.actualStart),
      actualFinish: date(input.actualFinish),
      targetQty: new Prisma.Decimal(input.targetQty),
      actualQty: new Prisma.Decimal(input.actualQty),
      acceptedQty: new Prisma.Decimal(input.acceptedQty),
      progressPct: new Prisma.Decimal(progressPct),
      status: input.status,
      notes: input.notes || null,
      referenceNo: input.referenceNo || null,
      responsible: input.responsible || null,
      planTaskId: input.planTaskId || null,
      details: cleanJson(input.details),
      completedAt:
        input.status === 'COMPLETED'
          ? (current?.completedAt ?? new Date())
          : null,
    };
    const row = current
      ? await tx.milestone.update({
          where: { id: current.id },
          data: { ...fields, updatedAt: nextVersion(current.updatedAt) },
        })
      : await tx.milestone.create({
          data: { ...fields, requestId: input.requestId, payloadHash: hash },
        });
    if (linkedTask) {
      const tasks = await tx.planTask.findMany({
        where: { projectId: project.id, archivedAt: null },
      });
      const candidate = {
        ...serializeTask(linkedTask),
        progressPct,
        actualStart: input.actualStart,
        actualFinish: input.actualFinish,
      };
      const plan = tasks.map((task) =>
        task.id === linkedTask.id ? candidate : serializeTask(task),
      );
      validatePlan(plan, today());
      const summary = summarizeTasks(plan);
      if (project.timePlanActive && !summary.ready)
        throw new ProjectHubError(
          'Total bobot Time Plan aktif harus tetap tepat 100%.',
        );
      await tx.planTask.update({
        where: { id: linkedTask.id },
        data: {
          progressPct,
          actualStart: date(input.actualStart),
          actualFinish: date(input.actualFinish),
        },
      });
      await tx.project.update({
        where: { id: project.id },
        data: {
          updatedAt: nextVersion(project.updatedAt),
          ...(project.timePlanActive ? { progressPct: summary.progress } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          projectId: project.id,
          entityType: 'PlanTask',
          entityId: linkedTask.id,
          action: 'PLAN_TASK_OPERATION_SYNCED',
          metadata: cleanJson({
            operationId: row.id,
            before: serializeTask(linkedTask),
            after: candidate,
            weightedProgress: summary.progress,
            synced: project.timePlanActive,
          }),
        },
      });
    } else {
      await touchProject(tx, project.id, project.updatedAt);
    }
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        projectId: project.id,
        entityType: 'Milestone',
        entityId: row.id,
        action: current
          ? 'PACKAGE_OPERATION_UPDATED'
          : 'PACKAGE_OPERATION_CREATED',
        metadata: cleanJson({
          before: current
            ? {
                phase: current.phase,
                status: current.status,
                targetQty: current.targetQty?.toFixed(4),
                actualQty: current.actualQty?.toFixed(4),
                acceptedQty: current.acceptedQty?.toFixed(4),
                actualStart: day(current.actualStart),
                actualFinish: day(current.actualFinish),
                details: current.details,
              }
            : null,
          after: { ...payload, progressPct },
          reopenReason: input.reopenReason,
        }),
      },
    });
    return { duplicate: false, id: row.id };
  }, options);
}
