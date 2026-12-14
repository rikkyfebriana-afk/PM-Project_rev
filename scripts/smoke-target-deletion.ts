import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import pg from 'pg';
import { addDays, weekStart } from '../lib/team-targets/model.ts';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
  post: (
    path: string,
    body: FormData,
    values: Record<string, string>,
  ) => Promise<{ status: number; text: string }>;
  actionStateForm: (name: string, filename: string) => Promise<FormData>;
};

// Only synthetic rows in the isolated acceptance database. Never loads .env.
export async function smokeTargetDeletion({
  request,
  login,
  post,
  actionStateForm,
}: Harness) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
  const week = weekStart(today);
  const backlogDate = addDays(week, -7);
  const projectId = 'target-delete-project';
  const targetPath = `/team-targets?week=${week}`;
  const forms = new Map<string, FormData>();
  const action = async (name: string, values: Record<string, string>) => {
    const original = forms.get(name);
    assert.ok(original, `Prepared action ${name} must exist`);
    const body = new FormData();
    for (const [key, value] of original) body.append(key, value);
    const result = await post(targetPath, body, values);
    assert.ok(
      [200, 303].includes(result.status),
      `${name} should reach the server action`,
    );
    assert.ok(!result.text.includes('Failed to find Server Action'));
    return result.text;
  };
  const row = async (id: string) =>
    (
      await db.query(
        `SELECT *, "targetQty"::text AS "targetQty", "actualQty"::text AS "actualQty" FROM "DailyTarget" WHERE id=$1`,
        [id],
      )
    ).rows[0];
  const deletion = (id: string, version = 1) => ({
    id,
    version: String(version),
    requestId: randomUUID(),
    reason: 'Aktivitas contoh tercatat dua kali',
    confirm: 'yes',
  });
  const auditCount = async (id: string) =>
    Number(
      (
        await db.query(
          `SELECT count(*) FROM "AuditLog" WHERE "entityType"='DailyTarget' AND "entityId"=$1 AND action='DAILY_TARGET_DELETED'`,
          [id],
        )
      ).rows[0].count,
    );
  const projectInvariant = async () =>
    (
      await db.query(
        `SELECT status,phase,"progressPct"::text,"poValue"::text,"budgetValue"::text,"actualCost"::text,"forecastCost"::text,"actualFinish" FROM "Project" WHERE id=$1`,
        [projectId],
      )
    ).rows[0];
  const targetInvariant = (target: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(target).filter(
        ([key]) => !['deletedAt', 'version', 'updatedAt'].includes(key),
      ),
    );
  const seedTarget = async (
    id: string,
    options: {
      status?: string;
      scheduledDate?: string;
      general?: boolean;
    } = {},
  ) => {
    const status = options.status ?? 'IN_PROGRESS';
    await db.query(
      `INSERT INTO "DailyTarget" (id,"requestId","projectId","createdById",title,pic,"scheduledDate","originalDate","targetQty","actualQty",unit,priority,status,notes,"completedAt","updatedAt") VALUES ($1,$2,$3,'smoke-pm',$4,'QA PIC without account',$5,$5,2,$6,'aktivitas','HIGH',$7,'Synthetic target deletion acceptance fixture',$8,now())`,
      [
        id,
        randomUUID(),
        options.general ? null : projectId,
        `QA TARGET DELETE ${id}`,
        options.scheduledDate ?? today,
        status === 'DONE' ? 2 : 1,
        status,
        status === 'DONE' ? new Date() : null,
      ],
    );
    return row(id);
  };
  const editValues = (target: Record<string, unknown>) => ({
    id: String(target.id),
    version: String(target.version),
    requestId: String(target.requestId),
    projectId: String(target.projectId ?? ''),
    title: String(target.title),
    pic: String(target.pic),
    scheduledDate: String(
      target.scheduledDate instanceof Date
        ? target.scheduledDate.toISOString().slice(0, 10)
        : target.scheduledDate,
    ),
    targetQty: String(target.targetQty),
    actualQty: String(target.actualQty),
    unit: String(target.unit),
    priority: String(target.priority),
    status: String(target.status),
    notes: String(target.notes),
    rescheduleReason: '',
  });
  try {
    await db.query(
      `INSERT INTO "Project" (id,code,name,"clientName","projectManagerId","poValue","budgetValue","actualCost","costOpeningBalance","forecastCost","updatedAt") VALUES ($1,'QA-TARGET-DELETE','QA manual target deletion project','QA target customer','smoke-pm',1000.25,800.50,150.75,150.75,900.25,now())`,
      [projectId],
    );
    const original = await seedTarget('target-delete-today');
    await seedTarget('target-delete-backlog', { scheduledDate: backlogDate });
    await seedTarget('target-delete-general', { general: true });
    await seedTarget('target-delete-done', { status: 'DONE' });
    await seedTarget('target-delete-cancelled', { status: 'CANCELLED' });
    await seedTarget('target-delete-visible-control');
    await login('smoke-pm');
    for (const name of [
      'deleteDailyTarget',
      'saveDailyTarget',
      'completeDailyTarget',
    ])
      forms.set(
        name,
        await actionStateForm(name, 'app/actions/team-targets.ts'),
      );
    const initialProject = await projectInvariant();
    const requestValues = deletion(String(original.id));
    await login('smoke-viewer');
    await action('deleteDailyTarget', requestValues);
    assert.equal(
      (await row(String(original.id))).deletedAt,
      null,
      'Viewer cannot delete targets even with a replayed Admin/PM form',
    );
    assert.equal(await auditCount(String(original.id)), 0);
    const viewerPage = await (await request(targetPath)).text();
    assert.ok(
      !viewerPage.includes('Hapus target'),
      'Viewer must not receive delete controls',
    );
    await login('smoke-pm');
    for (const patch of [
      { confirm: '' },
      { reason: 'x' },
      { requestId: 'bad' },
      { version: '999' },
      { id: 'missing-target-delete' },
    ]) {
      await action('deleteDailyTarget', { ...requestValues, ...patch });
      assert.equal(
        (await row(String(original.id))).deletedAt,
        null,
        'Invalid or stale deletion cannot change a target',
      );
      assert.equal(await auditCount(String(original.id)), 0);
    }
    await action('deleteDailyTarget', requestValues);
    const deleted = await row(String(original.id));
    assert.ok(deleted.deletedAt, 'Target row remains as a soft-deleted record');
    assert.equal(deleted.version, 2);
    assert.deepEqual(
      targetInvariant(deleted),
      targetInvariant(original),
      'Deletion preserves target quantities, original status, dates and identity',
    );
    assert.deepEqual(
      await projectInvariant(),
      initialProject,
      'Deletion never changes project progress or commercial figures',
    );
    assert.equal(await auditCount(String(original.id)), 1);
    const audit = (
      await db.query(
        `SELECT metadata FROM "AuditLog" WHERE "entityType"='DailyTarget' AND "entityId"=$1 AND action='DAILY_TARGET_DELETED'`,
        [original.id],
      )
    ).rows[0].metadata;
    assert.equal(audit.reason, requestValues.reason);
    assert.equal(audit.before.title, original.title);
    assert.equal(audit.before.status, original.status);
    assert.equal(audit.before.requestId, original.requestId);
    assert.ok(
      audit.before.originalDate &&
        audit.before.createdAt &&
        audit.before.createdById,
      'Audit retains the full original activity identity',
    );
    const retry = await action('deleteDailyTarget', requestValues);
    assert.ok(
      !retry.includes('Aktivitas sudah berubah'),
      'Same request retries must be recognized before the stale-version guard',
    );
    assert.equal(await auditCount(String(original.id)), 1);
    assert.equal((await row(String(original.id))).version, 2);
    const changedRetry = await action('deleteDailyTarget', {
      ...requestValues,
      reason: 'Alasan berbeda memakai request yang sama',
    });
    assert.match(
      changedRetry,
      /Permintaan|permintaan|tidak valid|berbeda/,
      'Changed payload cannot reuse the original deletion request',
    );
    await action('deleteDailyTarget', {
      ...requestValues,
      id: 'target-delete-visible-control',
    });
    assert.equal(
      (await row('target-delete-visible-control')).deletedAt,
      null,
      'A deletion request key cannot be reused to remove a different activity',
    );
    await action('deleteDailyTarget', {
      ...requestValues,
      requestId: randomUUID(),
    });
    await action('saveDailyTarget', {
      ...editValues(deleted),
      title: 'MUST NOT RESTORE DELETED TARGET',
    });
    await action('completeDailyTarget', {
      id: deleted.id,
      version: String(deleted.version),
      confirm: 'yes',
    });
    await action('saveDailyTarget', {
      ...editValues(original),
      id: '',
      version: '0',
    });
    assert.deepEqual(
      await row(String(original.id)),
      deleted,
      'Old forms and create retries cannot restore a deleted target',
    );

    for (const operation of ['edit', 'complete']) {
      const id = `target-delete-race-${operation}`;
      const raceOriginal = await seedTarget(id);
      const remove = deletion(id);
      const write =
        operation === 'edit'
          ? action('saveDailyTarget', {
              ...editValues(raceOriginal),
              title: `${raceOriginal.title} UPDATED`,
            })
          : action('completeDailyTarget', { id, version: '1', confirm: 'yes' });
      await Promise.all([action('deleteDailyTarget', remove), write]);
      const winner = await row(id);
      assert.equal(
        winner.version,
        2,
        'Only one operation using the same version can win',
      );
      assert.equal(
        Number(
          (
            await db.query(
              `SELECT count(*) FROM "AuditLog" WHERE "entityType"='DailyTarget' AND "entityId"=$1`,
              [id],
            )
          ).rows[0].count,
        ),
        1,
      );
      if (!winner.deletedAt) await action('deleteDailyTarget', deletion(id, 2));
      assert.ok((await row(id)).deletedAt);
      assert.equal(await auditCount(id), 1);
    }
    const same = await seedTarget('target-delete-identical-race');
    const sameRequest = deletion(String(same.id));
    await Promise.all([
      action('deleteDailyTarget', sameRequest),
      action('deleteDailyTarget', sameRequest),
    ]);
    assert.equal((await row(String(same.id))).version, 2);
    assert.equal(
      await auditCount(String(same.id)),
      1,
      'Double clicks create one deletion and one audit',
    );

    await login('smoke-admin');
    const actorRetry = await action('deleteDailyTarget', requestValues);
    assert.match(
      actorRetry,
      /Permintaan|permintaan|tidak valid|berbeda/,
      'A different actor cannot claim an existing request',
    );
    await action('deleteDailyTarget', deletion('target-delete-general'));
    assert.ok(
      (await row('target-delete-general')).deletedAt,
      'Admin can delete general activities without a project',
    );
    await db.query(
      `UPDATE "Project" SET status='CLOSED',phase='CLOSED',"progressPct"=100,"actualFinish"=current_date WHERE id=$1`,
      [projectId],
    );
    const closedProject = await projectInvariant();
    const closedPage = await (await request(targetPath)).text();
    assert.ok(
      closedPage.includes('QA TARGET DELETE target-delete-backlog') &&
        closedPage.includes('Hapus'),
      'Closed-project backlog keeps an explicit cleanup action',
    );
    for (const id of ['target-delete-backlog', 'target-delete-done'])
      await action('deleteDailyTarget', deletion(id));
    assert.ok((await row('target-delete-backlog')).deletedAt);
    const deletedDone = await row('target-delete-done');
    assert.equal(deletedDone.status, 'DONE');
    assert.ok(
      deletedDone.completedAt && deletedDone.deletedAt,
      'Deleting completed work retains its completion evidence',
    );
    assert.deepEqual(
      await projectInvariant(),
      closedProject,
      'Closed projects remain closed after cleanup',
    );
    await db.query(
      `UPDATE "Project" SET status='CANCELLED',phase='PLANNING' WHERE id=$1`,
      [projectId],
    );
    const cancelledProject = await projectInvariant();
    await action('deleteDailyTarget', deletion('target-delete-cancelled'));
    assert.ok(
      (await row('target-delete-cancelled')).deletedAt,
      'Cancelled-project activities can also be cleaned up',
    );
    assert.deepEqual(await projectInvariant(), cancelledProject);

    const archived = await seedTarget('target-delete-archived');
    await db.query(`UPDATE "Project" SET "deletedAt"=now() WHERE id=$1`, [
      projectId,
    ]);
    await action('deleteDailyTarget', deletion(String(archived.id)));
    assert.equal(
      (await row(String(archived.id))).deletedAt,
      null,
      'Archived-project access restrictions still apply',
    );
    await db.query(`UPDATE "Project" SET "deletedAt"=NULL WHERE id=$1`, [
      projectId,
    ]);

    const board = await (await request(targetPath)).text();
    for (const id of [
      'target-delete-today',
      'target-delete-backlog',
      'target-delete-done',
      'target-delete-cancelled',
      'target-delete-general',
    ])
      assert.ok(
        !board.includes(`QA TARGET DELETE ${id}`),
        `${id} must disappear from the weekly board, backlog and WhatsApp preview`,
      );
    assert.ok(board.includes('QA TARGET DELETE target-delete-visible-control'));
    const dashboard = await (await request('/dashboard')).text();
    assert.ok(
      !dashboard.includes('QA TARGET DELETE target-delete-today') &&
        !dashboard.includes('QA TARGET DELETE target-delete-backlog'),
      'Dashboard target queue excludes deleted work',
    );
    const hub = (
      await (await request(`/projects/${projectId}?tab=planning`)).text()
    ).replaceAll('\\"', '"');
    const dailyData = hub.match(/"dailyTargets":(\[[\s\S]*?\]),"boqs"/)?.[1];
    assert.ok(dailyData, 'Project detail serializes its daily target list');
    assert.ok(
      !dailyData.includes('target-delete-today') &&
        !dailyData.includes('target-delete-backlog'),
      'Project target list excludes deleted rows while audit history remains available',
    );
    const report = await request(
      `/api/reports/board?format=xlsx&year=${today.slice(0, 4)}&projectId=${projectId}`,
    );
    assert.equal(report.status, 200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await report.arrayBuffer()) as never);
    const targetSheet = workbook.getWorksheet('Target Harian')!;
    assert.ok(targetSheet);
    const reportText: string[] = [];
    targetSheet.eachRow((line) =>
      line.eachCell((cell) => reportText.push(String(cell.value ?? ''))),
    );
    assert.ok(
      reportText.includes('QA TARGET DELETE target-delete-visible-control'),
    );
    assert.ok(
      !reportText.includes('QA TARGET DELETE target-delete-today') &&
        !reportText.includes('QA TARGET DELETE target-delete-backlog'),
      'BOD workbook excludes deleted work',
    );
    console.log(
      'PASS Target Tim deletion: PM/Admin, Viewer denial, reason/confirmation, stale versions, idempotent/concurrent requests, no restore, closed/cancelled cleanup, immutable history/progress/costs and board/dashboard/hub/report exclusion',
    );
  } finally {
    await db.end();
  }
}
