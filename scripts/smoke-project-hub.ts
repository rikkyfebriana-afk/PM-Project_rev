import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  post: (
    path: string,
    body: FormData,
    values: Record<string, string>,
  ) => Promise<{ status: number; text: string }>;
  login: (username: string) => Promise<string>;
  actionStateForm: (name: string, file: string) => Promise<FormData>;
};
// Only the isolated acceptance database; never reads application environment files.
export async function smokeProjectHub({
  request,
  post,
  login,
  actionStateForm,
}: Harness) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  const path = '/projects/hub-project';
  const files: Record<string, string> = {
    saveOperation: 'operations',
    savePlanTask: 'time-plan',
    updateProjectAction: 'projects',
    saveDailyTarget: 'team-targets',
  };
  const action = (name: string) =>
    actionStateForm(name, `app/actions/${files[name] ?? 'project-hub'}.ts`);
  const submit = async (name: string, values: Record<string, string>) => {
    const route =
      name === 'updateProjectAction'
        ? '/projects'
        : name === 'savePlanTask'
          ? '/time-plan?projectId=hub-project'
          : name === 'saveOperation'
            ? '/production'
            : path;
    const result = await post(route, await action(name), values);
    assert.ok(
      [200, 303].includes(result.status),
      `${name} should reach its server action (${result.status})`,
    );
    assert.ok(!result.text.includes('Failed to find Server Action'), name);
    return result;
  };
  const version = async (table: string, id: string) =>
    String(
      (
        await db.query(
          `SELECT to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS version FROM "${table}" WHERE id=$1`,
          [id],
        )
      ).rows[0].version,
    );
  const packageRow = async (code = 'HUB-PANEL') =>
    (
      await db.query(
        `SELECT * FROM "ProjectPackage" WHERE "projectId"='hub-project' AND code=$1`,
        [code],
      )
    ).rows[0];
  const operationRow = async (title: string) =>
    (
      await db.query(
        `SELECT *,"actualQty"::text AS actual,"acceptedQty"::text AS accepted FROM "Milestone" WHERE "projectId"='hub-project' AND title=$1 ORDER BY "createdAt" DESC LIMIT 1`,
        [title],
      )
    ).rows[0];
  const proof = async (id: string, category: string) =>
    db.query(
      `INSERT INTO "Document" (id,"projectId","milestoneId","uploadedById",category,status,"originalName",bucket,"objectKey","mimeType","sizeBytes") VALUES ($1,'hub-project',$2,'smoke-pm',$3::"DocumentCategory",'READY',$4,'fixture',$1,'application/pdf',100)`,
      [randomUUID(), id, category, `${category} project hub fixture.pdf`],
    );
  const input = (
    packageId: string,
    phase: string,
    title: string,
    targetQty = '10',
  ): Record<string, string> => ({
    id: '',
    updatedAt: '',
    projectId: 'hub-project',
    requestId: randomUUID(),
    packageId,
    planTaskId: '',
    phase,
    title,
    targetQty,
    actualQty: '0',
    acceptedQty: '0',
    plannedStart: '2026-01-01',
    plannedDate: '2026-01-31',
    actualStart: '',
    actualFinish: '',
    progressPct: '0',
    status: 'UPCOMING',
    referenceNo: '',
    responsible: 'QA PIC team',
    notes: 'Synthetic hub test',
    reopenReason: '',
    details: '{}',
  });
  const edit = async (
    base: Record<string, string>,
    changes: Record<string, string>,
  ) => {
    const row = await operationRow(base.title);
    assert.ok(row, `Operation ${base.title} should exist`);
    return {
      ...base,
      id: String(row.id),
      updatedAt: await version('Milestone', String(row.id)),
      ...changes,
    };
  };
  try {
    await login('smoke-pm');
    await db.query(`INSERT INTO "Project" (id,code,name,"clientName","poValue","customerPoNumber","budgetValue","actualCost","costOpeningBalance","forecastCost","updatedAt") VALUES ('hub-project','QA-HUB','QA unified project','QA customer',987654.32,'PO-HUB-SECRET',314159.27,27182.81,27182.81,33333.29,now()),('hub-foreign','QA-HUB-FOREIGN','Foreign hub project','Foreign client',0,NULL,0,0,0,0,now());
   INSERT INTO "PlanTask" (id,"projectId",phase,title,responsible,weight,"progressPct","plannedStart","plannedFinish","updatedAt") VALUES ('hub-task','hub-project','PRODUCTION','QA weighted fabrication','QA PIC team',100,0,'2026-01-01','2026-01-31',now());
   INSERT INTO "Milestone" (id,"projectId",phase,title,"plannedDate","updatedAt") VALUES ('hub-legacy','hub-project','PRODUCTION','QA legacy operation remains','2026-01-31',now());`);
    assert.equal((await request(path)).status, 200);
    assert.ok(
      (await (await request('/projects')).text()).includes(
        'href="/projects/hub-project"',
      ),
    );
    const missingProject = await request('/projects/nonexistent-hub');
    assert.ok([200, 404].includes(missingProject.status));
    assert.match(
      await missingProject.text(),
      /This page could not be found|NEXT_HTTP_ERROR_FALLBACK;404/,
    );
    const site = {
      id: '',
      updatedAt: '',
      projectId: 'hub-project',
      code: ' hub-site ',
      name: 'QA Bekasi site',
      address: 'QA site address',
      responsible: 'QA site PIC',
      notes: 'Fixture site',
    };
    await submit('saveProjectSite', site);
    const siteId = String(
      (
        await db.query(
          `SELECT id FROM "ProjectSite" WHERE "projectId"='hub-project' AND code='HUB-SITE'`,
        )
      ).rows[0].id,
    );
    await submit('saveProjectSite', site);
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "ProjectSite" WHERE "projectId"='hub-project'`,
          )
        ).rows[0].count,
      ),
      1,
    );
    await submit('saveProjectSite', {
      ...site,
      id: siteId,
      updatedAt: await version('ProjectSite', siteId),
      name: 'QA Bekasi site updated',
    });
    await submit('saveProjectSite', {
      ...site,
      id: siteId,
      updatedAt: '2026-01-01T00:00:00.000Z',
      name: 'Stale update',
    });
    assert.equal(
      (await db.query(`SELECT name FROM "ProjectSite" WHERE id=$1`, [siteId]))
        .rows[0].name,
      'QA Bekasi site updated',
    );
    await db.query(
      `INSERT INTO "ProjectSite" (id,"projectId",code,name,"updatedAt") VALUES ('hub-foreign-site','hub-foreign','FOREIGN','Foreign site',now())`,
    );
    const pkg = {
      id: '',
      updatedAt: '',
      projectId: 'hub-project',
      siteId,
      code: 'HUB-PANEL',
      name: 'QA ten panel package',
      unit: 'PCS',
      quantity: '10',
      serialNumbers: 'QA-A01–A10',
      responsible: 'QA package PIC',
      template: 'INSTALLATION',
      requiredPhases: JSON.stringify([
        'PRODUCTION',
        'FAT',
        'DELIVERY',
        'INSTALLATION',
        'BAST',
      ]),
      plannedStart: '2026-01-01',
      plannedFinish: '2026-01-31',
      notes: 'Fixture scope',
    };
    await submit('saveProjectPackage', { ...pkg, siteId: 'hub-foreign-site' });
    assert.equal(
      await packageRow(),
      undefined,
      'Foreign site must not be linked',
    );
    await submit('saveProjectPackage', pkg);
    const packageId = String((await packageRow()).id);
    await submit('saveProjectPackage', {
      ...pkg,
      code: 'HUB-SUPPLY',
      name: 'QA supply package',
      template: 'SUPPLY',
      requiredPhases: '["DELIVERY"]',
      quantity: '5',
    });
    const supplyId = String((await packageRow('HUB-SUPPLY')).id);
    const retryBatch = input(
      supplyId,
      'DELIVERY',
      'QA safe retry small batch',
      '2',
    );
    await submit('savePackageOperation', retryBatch);
    await submit('savePackageOperation', retryBatch);
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "Milestone" WHERE "packageId"=$1`,
            [supplyId],
          )
        ).rows[0].count,
      ),
      1,
      'Partial batch create requires idempotency, not only allocation cap',
    );
    await submit('savePackageOperation', {
      ...input(packageId, 'PRODUCTION', 'QA foreign package'),
      projectId: 'hub-foreign',
    });
    assert.equal(await operationRow('QA foreign package'), undefined);
    const production: Record<string, string> = {
      ...input(packageId, 'PRODUCTION', 'QA hub production'),
      planTaskId: 'hub-task',
    };
    // A task may have started before any finished units earn progress. Linking
    // an unstarted batch must not erase that recorded actual start date.
    await submit('savePlanTask', {
      id: 'hub-task',
      projectId: 'hub-project',
      updatedAt: await version('Project', 'hub-project'),
      title: 'QA weighted fabrication',
      phase: 'PRODUCTION',
      responsible: 'QA PIC team',
      weight: '100',
      progressPct: '0',
      plannedStart: '2026-01-01',
      plannedFinish: '2026-01-31',
      actualStart: '2026-01-02',
      actualFinish: '',
      sortOrder: '0',
      predecessorId: '',
      notes: '',
    });
    const linkState = async () => ({
      task: (
        await db.query(`SELECT *,to_char("actualStart",'YYYY-MM-DD') AS "actualStartDay" FROM "PlanTask" WHERE id='hub-task'`)
      ).rows[0],
      project: (
        await db.query(
          `SELECT "updatedAt","progressPct","timePlanActive" FROM "Project" WHERE id='hub-project'`,
        )
      ).rows[0],
      audits: Number(
        (
          await db.query(
            `SELECT count(*) FROM "AuditLog" WHERE "projectId"='hub-project'`,
          )
        ).rows[0].count,
      ),
    });
    const beforeLink = await linkState();
    assert.equal(
      beforeLink.task.actualStartDay,
      '2026-01-02',
    );
    const rejectedLink = await submit('savePackageOperation', production);
    assert.ok(
      rejectedLink.text.includes(
        'Realisasi Time Plan yang sudah berjalan harus sesuai dengan batch sebelum dihubungkan',
      ),
    );
    assert.equal(await operationRow(production.title), undefined);
    assert.deepEqual(
      await linkState(),
      beforeLink,
      'Rejected initial linking preserves task dates, project version/progress and audits',
    );
    production.actualStart = '2026-01-02';
    await submit('savePackageOperation', production);
    const prod = await operationRow(production.title);
    assert.ok(prod);
    assert.equal(
      (await linkState()).task.actualStartDay,
      '2026-01-02',
      'A matching started zero-percent task can be linked without losing its start date',
    );
    await submit('savePackageOperation', production);
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "Milestone" WHERE "packageId"=$1 AND phase='PRODUCTION'`,
            [packageId],
          )
        ).rows[0].count,
      ),
      1,
      'Create retries cannot duplicate batch allocations',
    );
    await submit('saveProjectPackage', {
      ...pkg,
      id: packageId,
      updatedAt: await version('ProjectPackage', packageId),
      template: 'SUPPLY',
      requiredPhases: '["DELIVERY"]',
    });
    assert.equal(
      (await packageRow()).template,
      'INSTALLATION',
      'Scope cannot silently drop stages after operations exist',
    );
    await db.query(
      `UPDATE "Project" SET "timePlanActive"=true WHERE id='hub-project'`,
    );
    await submit(
      'savePackageOperation',
      await edit(production, { actualQty: '8', actualStart: '2026-01-02' }),
    );
    assert.equal((await operationRow(production.title)).actual, '8.0000');
    assert.equal(
      String(
        (
          await db.query(
            `SELECT "progressPct"::text AS progress FROM "Project" WHERE id='hub-project'`,
          )
        ).rows[0].progress,
      ),
      '80.00',
    );
    await submit('savePlanTask', {
      id: 'hub-task',
      projectId: 'hub-project',
      updatedAt: await version('Project', 'hub-project'),
      title: 'QA weighted fabrication',
      phase: 'PRODUCTION',
      responsible: 'QA PIC team',
      weight: '100',
      progressPct: '50',
      plannedStart: '2026-01-01',
      plannedFinish: '2026-01-31',
      actualStart: '2026-01-02',
      actualFinish: '',
      sortOrder: '0',
      predecessorId: '',
      notes: '',
    });
    assert.equal(
      String(
        (
          await db.query(
            `SELECT "progressPct"::text AS progress FROM "PlanTask" WHERE id='hub-task'`,
          )
        ).rows[0].progress,
      ),
      '80.00',
      'Linked task progress cannot diverge through a second editor',
    );
    const generic = await action('saveOperation');
    await post('/production', generic, {
      id: String(prod.id),
      updatedAt: await version('Milestone', String(prod.id)),
      projectId: 'hub-project',
      phase: 'PRODUCTION',
      title: production.title,
      plannedDate: '2026-01-31',
      progressPct: '20',
      status: 'UPCOMING',
      notes: '',
      referenceNo: '',
      responsible: 'QA',
    });
    assert.equal(
      (await operationRow(production.title)).actual,
      '8.0000',
      'Generic legacy editor cannot mutate packaged records',
    );
    const fat = input(packageId, 'FAT', 'QA hub FAT');
    await submit('savePackageOperation', fat);
    const fatRow = await operationRow(fat.title);
    assert.ok(fatRow);
    await submit(
      'savePackageOperation',
      await edit(fat, {
        actualQty: '6',
        actualStart: '2026-01-03',
        details: '{"testResult":"PARTIAL"}',
      }),
    );
    assert.equal(
      (await operationRow(fat.title)).actual,
      '0.0000',
      'Passed quantity requires evidence and reference',
    );
    await proof(String(fatRow.id), 'FAT');
    await submit(
      'savePackageOperation',
      await edit(fat, {
        actualQty: '9',
        actualStart: '2026-01-03',
        referenceNo: 'FAT-HUB',
        details: '{"testResult":"PARTIAL"}',
      }),
    );
    assert.equal(
      (await operationRow(fat.title)).actual,
      '0.0000',
      'Cannot pass more FAT units than fabrication completed',
    );
    await db.query(
      `INSERT INTO "ActionItem" (id,"projectId","milestoneId",title,status,"updatedAt") VALUES ('hub-punch','hub-project',$1,'QA unresolved FAT finding','OPEN',now())`,
      [fatRow.id],
    );
    await submit(
      'savePackageOperation',
      await edit(fat, {
        actualQty: '6',
        actualStart: '2026-01-03',
        referenceNo: 'FAT-HUB',
        details: '{"testResult":"PARTIAL"}',
      }),
    );
    assert.equal(
      (await operationRow(fat.title)).actual,
      '0.0000',
      'Open FAT findings block accepted unit realization',
    );
    await db.query(
      `UPDATE "ActionItem" SET status='RESOLVED',"resolvedAt"=now() WHERE id='hub-punch'`,
    );
    await submit(
      'savePackageOperation',
      await edit(fat, {
        actualQty: '6',
        actualStart: '2026-01-03',
        referenceNo: 'FAT-HUB',
        details: '{"testResult":"PARTIAL"}',
      }),
    );
    assert.equal((await operationRow(fat.title)).actual, '6.0000');
    const delivery = input(packageId, 'DELIVERY', 'QA hub shipment one', '4');
    await submit('savePackageOperation', delivery);
    const ship = await operationRow(delivery.title);
    assert.ok(ship);
    await proof(String(ship.id), 'DELIVERY_ORDER');
    const receiptDetails = JSON.stringify({
      carrier: 'QA courier',
      vehicleNo: 'QA-001',
      destination: 'QA Bekasi site',
      recipient: 'QA site receiver',
      condition: 'Good',
      serialNumbers: 'QA-A01–A04',
    });
    await submit(
      'savePackageOperation',
      await edit(delivery, {
        actualQty: '4',
        acceptedQty: '3',
        actualStart: '2026-01-04',
        referenceNo: 'DO-HUB-1',
        details: receiptDetails,
      }),
    );
    assert.equal((await operationRow(delivery.title)).accepted, '3.0000');
    assert.equal(
      String(
        (
          await db.query(
            `SELECT "progressPct"::text AS progress FROM "Milestone" WHERE id=$1`,
            [ship.id],
          )
        ).rows[0].progress,
      ),
      '75.00',
    );
    const install = input(packageId, 'INSTALLATION', 'QA hub installation');
    await submit('savePackageOperation', install);
    await submit(
      'savePackageOperation',
      await edit(install, { actualQty: '4', actualStart: '2026-01-05' }),
    );
    assert.equal(
      (await operationRow(install.title)).actual,
      '0.0000',
      'Cannot install more than received site quantity',
    );
    await submit(
      'savePackageOperation',
      await edit(install, {
        actualQty: '2',
        actualStart: '2026-01-05',
        details:
          '{"siteReadiness":"Power ready","blocker":"QA waiting for access","nextAction":"QA coordinate site entry","nextActionDue":"2026-01-06"}',
      }),
    );
    assert.equal((await operationRow(install.title)).actual, '2.0000');
    await submit(
      'savePackageOperation',
      await edit(fat, {
        actualQty: '2',
        actualStart: '2026-01-03',
        referenceNo: 'FAT-HUB',
        details: '{"testResult":"PARTIAL"}',
        reopenReason: 'Correction below shipped units',
      }),
    );
    assert.equal(
      (await operationRow(fat.title)).actual,
      '6.0000',
      'Upstream corrections cannot invalidate shipments',
    );
    await submit('saveProjectPackage', {
      ...pkg,
      id: packageId,
      updatedAt: await version('ProjectPackage', packageId),
      quantity: '5',
    });
    assert.equal(String((await packageRow()).quantity), '10.0000');
    await submit('saveProjectPackage', {
      ...pkg,
      id: packageId,
      updatedAt: await version('ProjectPackage', packageId),
      unit: 'M',
    });
    assert.equal(
      (await packageRow()).unit,
      'PCS',
      'Used package unit cannot reinterpret recorded quantities',
    );
    const projectValues: Record<string, string> = {
      id: 'hub-project',
      code: 'QA-HUB',
      name: 'QA unified project',
      clientName: 'QA customer',
      status: 'CLOSED',
      health: 'ON_TRACK',
      phase: 'CLOSED',
      progressPct: '100',
      poValue: '987654.32',
      budgetValue: '314159.27',
      actualCost: '27182.81',
      forecastCost: '33333.29',
      address: '',
      latitude: '',
      longitude: '',
      plannedStart: '',
      plannedFinish: '',
      actualFinish: '2026-01-31',
      projectManagerId: '',
    };
    await db.query(`
      INSERT INTO "Project" (id,code,name,"clientName","updatedAt") VALUES
        ('hub-legacy-close-fat','QA-HUB-LEGACY-FAT','QA legacy FAT close guard','QA customer',now()),
        ('hub-legacy-close-action','QA-HUB-LEGACY-ACTION','QA legacy action close guard','QA customer',now()),
        ('hub-legacy-close-empty','QA-HUB-LEGACY-EMPTY','QA empty legacy project','QA customer',now());
      INSERT INTO "Milestone" (id,"projectId",phase,title,"plannedDate","updatedAt") VALUES
        ('hub-legacy-close-fat-row','hub-legacy-close-fat','FAT','QA pending legacy FAT','2026-01-31',now());
      INSERT INTO "ActionItem" (id,"projectId",title,status,"updatedAt") VALUES
        ('hub-legacy-close-action-row','hub-legacy-close-action','QA open legacy action','OPEN',now());
    `);
    const legacyCloseValues = (id: string, code: string, name: string) => ({
      ...projectValues,
      id,
      code,
      name,
      poValue: '0',
      budgetValue: '0',
      actualCost: '0',
      forecastCost: '0',
    });
    const closeState = async (id: string) =>
      (
        await db.query(
          `SELECT name,status,phase,"progressPct"::text AS progress,"actualFinish","updatedAt" FROM "Project" WHERE id=$1`,
          [id],
        )
      ).rows[0];
    for (const fixture of [
      {
        id: 'hub-legacy-close-fat',
        code: 'QA-HUB-LEGACY-FAT',
        name: 'QA legacy FAT close guard',
        reason: 'milestone atau batch yang belum selesai',
      },
      {
        id: 'hub-legacy-close-action',
        code: 'QA-HUB-LEGACY-ACTION',
        name: 'QA legacy action close guard',
        reason: 'temuan atau tindak lanjut belum ditutup',
      },
    ]) {
      const before = await closeState(fixture.id);
      const rejected = await submit('updateProjectAction', {
        ...legacyCloseValues(fixture.id, fixture.code, fixture.name),
        updatedAt: await version('Project', fixture.id),
      });
      assert.ok(rejected.text.includes(fixture.reason), fixture.id);
      assert.deepEqual(
        await closeState(fixture.id),
        before,
        'A rejected legacy close must preserve all master close fields and version',
      );
    }
    // A legacy project with no recorded operations does not need a new package.
    const emptyLegacy = legacyCloseValues(
      'hub-legacy-close-empty',
      'QA-HUB-LEGACY-EMPTY',
      'QA empty legacy project',
    );
    await submit('updateProjectAction', {
      ...emptyLegacy,
      updatedAt: await version('Project', emptyLegacy.id),
    });
    assert.equal((await closeState(emptyLegacy.id)).status, 'CLOSED');
    await submit('updateProjectAction', {
      ...emptyLegacy,
      name: 'QA empty legacy project edited after close',
      updatedAt: await version('Project', emptyLegacy.id),
    });
    assert.equal(
      (await closeState(emptyLegacy.id)).name,
      'QA empty legacy project edited after close',
      'A closed empty legacy project can still be edited with valid close fields',
    );
    await db.query(
      `UPDATE "ActionItem" SET status='RESOLVED' WHERE id='hub-legacy-close-action-row'`,
    );
    await submit('updateProjectAction', {
      ...legacyCloseValues(
        'hub-legacy-close-action',
        'QA-HUB-LEGACY-ACTION',
        'QA legacy action close guard',
      ),
      updatedAt: await version('Project', 'hub-legacy-close-action'),
    });
    assert.equal(
      (await closeState('hub-legacy-close-action')).status,
      'CLOSED',
      'Resolving a legacy action permits closure without creating packages',
    );
    await db.query(
      `UPDATE "Project" SET "timePlanActive"=false WHERE id='hub-project'`,
    );
    await submit('updateProjectAction', {
      ...projectValues,
      updatedAt: await version('Project', 'hub-project'),
    });
    assert.equal(
      (await db.query(`SELECT status FROM "Project" WHERE id='hub-project'`))
        .rows[0].status,
      'ACTIVE',
      'Incomplete package stages must block project closure',
    );
    await db.query(
      `UPDATE "Project" SET "timePlanActive"=true WHERE id='hub-project'`,
    );
    const overview = await (await request(path)).text();
    assert.ok(
      overview.includes('QA ten panel package') &&
        overview.includes('QA coordinate site entry'),
    );
    for (const tab of [
      'planning',
      'fabrication',
      'fat',
      'delivery',
      'site-work',
      'documents',
      'history',
    ])
      assert.equal((await request(`${path}?tab=${tab}`)).status, 200, tab);
    assert.ok(
      (await (await request(`${path}?tab=fabrication`)).text()).includes(
        'QA legacy operation remains',
      ),
    );
    // Explicit per-project permission rows override broad default Viewer visibility.
    await db.query(`UPDATE "User" SET "viewerPortfolioAccess"=false WHERE id='smoke-viewer';
   INSERT INTO "ViewerPermission" ("userId","projectId",scopes,"updatedAt") VALUES ('smoke-viewer','hub-project',ARRAY['PROJECT','OPERATIONS'],now()),('smoke-viewer','hub-foreign',ARRAY[]::text[],now());
   INSERT INTO "Boq" (id,"projectId",version,"updatedAt") VALUES ('hub-private-boq','hub-project',1,now());
   INSERT INTO "BoqItem" (id,"boqId","itemNo",description,unit,quantity,"unitPrice","lineTotal") VALUES ('hub-private-item','hub-private-boq','1','QA private HPP line','PCS',1,765432.19,765432.19);`);
    const viewerMutation = await action('saveProjectSite');
    await login('smoke-viewer');
    const viewerPage = await (await request(`${path}?tab=planning`)).text();
    assert.ok(viewerPage.includes('QA unified project'));
    for (const secret of [
      'PO-HUB-SECRET',
      '314159.27',
      '314.159,27',
      'QA private HPP line',
      'FAT project hub fixture.pdf',
    ])
      assert.ok(!viewerPage.includes(secret), secret);
    const forbiddenProject = await request('/projects/hub-foreign');
    const forbiddenHtml = await forbiddenProject.text();
    assert.ok([200, 404].includes(forbiddenProject.status));
    assert.match(
      forbiddenHtml,
      /This page could not be found|NEXT_HTTP_ERROR_FALLBACK;404/,
    );
    assert.ok(!forbiddenHtml.includes('Foreign hub project'));
    assert.ok(
      (await (await request(`${path}?tab=fat`)).text()).includes('QA hub FAT'),
    );
    await post(path, viewerMutation, { ...site, code: 'VIEWER-BLOCKED' });
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "ProjectSite" WHERE code='VIEWER-BLOCKED'`,
          )
        ).rows[0].count,
      ),
      0,
    );
    await db.query(
      `UPDATE "ViewerPermission" SET scopes=ARRAY['PROJECT'] WHERE "userId"='smoke-viewer' AND "projectId"='hub-project'`,
    );
    assert.ok(
      !(await (await request(`${path}?tab=fat`)).text()).includes('QA hub FAT'),
      'Revocation removes operational data from forged tabs too',
    );
    await login('smoke-admin');
    assert.ok(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "AuditLog" WHERE "projectId"='hub-project'`,
          )
        ).rows[0].count,
      ) > 5,
    );
    await submit(
      'savePackageOperation',
      await edit(production, {
        actualQty: '10',
        actualStart: '2026-01-02',
        actualFinish: '2026-01-08',
        status: 'COMPLETED',
      }),
    );
    await submit(
      'savePackageOperation',
      await edit(fat, {
        actualQty: '10',
        actualStart: '2026-01-03',
        actualFinish: '2026-01-09',
        referenceNo: 'FAT-HUB',
        details: '{"testResult":"PASSED"}',
        status: 'COMPLETED',
      }),
    );
    await submit(
      'savePackageOperation',
      await edit(delivery, {
        actualQty: '4',
        acceptedQty: '4',
        actualStart: '2026-01-04',
        actualFinish: '2026-01-10',
        referenceNo: 'DO-HUB-1',
        details: receiptDetails,
        status: 'COMPLETED',
      }),
    );
    const secondDelivery = input(
      packageId,
      'DELIVERY',
      'QA hub shipment two',
      '6',
    );
    await submit('savePackageOperation', secondDelivery);
    const second = await operationRow(secondDelivery.title);
    assert.ok(second);
    await proof(String(second.id), 'DELIVERY_ORDER');
    await submit(
      'savePackageOperation',
      await edit(secondDelivery, {
        actualQty: '6',
        acceptedQty: '6',
        actualStart: '2026-01-10',
        actualFinish: '2026-01-11',
        referenceNo: 'DO-HUB-2',
        details: receiptDetails,
        status: 'COMPLETED',
      }),
    );
    await submit(
      'savePackageOperation',
      await edit(install, {
        actualQty: '10',
        actualStart: '2026-01-05',
        actualFinish: '2026-01-12',
        status: 'COMPLETED',
      }),
    );
    const bast = input(packageId, 'BAST', 'QA partial handover');
    await submit('savePackageOperation', bast);
    const bastRecord = await operationRow(bast.title);
    assert.ok(bastRecord);
    await proof(String(bastRecord.id), 'BAST');
    await submit(
      'savePackageOperation',
      await edit(bast, {
        actualQty: '10',
        actualStart: '2026-01-12',
        actualFinish: '2026-01-13',
        referenceNo: 'BAST-HUB',
        status: 'COMPLETED',
      }),
    );
    assert.equal((await operationRow(bast.title)).actual, '10.0000');
    // The second supply package also remains part of the mandatory closing checklist.
    await proof(
      String((await operationRow(retryBatch.title)).id),
      'DELIVERY_ORDER',
    );
    await submit(
      'savePackageOperation',
      await edit(retryBatch, {
        actualQty: '2',
        acceptedQty: '2',
        actualStart: '2026-01-10',
        actualFinish: '2026-01-11',
        referenceNo: 'DO-SUPPLY-1',
        details: receiptDetails,
        status: 'COMPLETED',
      }),
    );
    const supplyRest = input(supplyId, 'DELIVERY', 'QA supply remaining', '3');
    await submit('savePackageOperation', supplyRest);
    await proof(
      String((await operationRow(supplyRest.title)).id),
      'DELIVERY_ORDER',
    );
    await submit(
      'savePackageOperation',
      await edit(supplyRest, {
        actualQty: '3',
        acceptedQty: '3',
        actualStart: '2026-01-11',
        actualFinish: '2026-01-12',
        referenceNo: 'DO-SUPPLY-2',
        details: receiptDetails,
        status: 'COMPLETED',
      }),
    );
    await submit('saveOperation', {
      id: 'hub-legacy',
      updatedAt: await version('Milestone', 'hub-legacy'),
      projectId: 'hub-project',
      phase: 'PRODUCTION',
      title: 'QA legacy operation remains',
      plannedDate: '2026-01-31',
      progressPct: '100',
      status: 'COMPLETED',
      notes: 'Legacy fixture completion',
      referenceNo: '',
      responsible: 'QA',
    });
    await submit('updateProjectAction', {
      ...projectValues,
      updatedAt: await version('Project', 'hub-project'),
    });
    assert.equal(
      (await db.query(`SELECT status FROM "Project" WHERE id='hub-project'`))
        .rows[0].status,
      'CLOSED',
      'All applicable stages and evidence permit closure',
    );
    await submit('saveProjectSite', { ...site, code: 'BLOCKED-CLOSED' });
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "ProjectSite" WHERE code='BLOCKED-CLOSED'`,
          )
        ).rows[0].count,
      ),
      0,
    );
    console.log(
      'PASS project hub sites/packages, scoped tabs, phase quantities/partial receipts, Time Plan rollup, safe retry, legacy preservation and close guards, cross-project guards, Viewer isolation and revocation',
    );
  } finally {
    await db.end();
  }
}
