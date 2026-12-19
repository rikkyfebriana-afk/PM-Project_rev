import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
  post: (
    path: string,
    body: FormData,
    values: Record<string, string>,
  ) => Promise<{ status: number; text: string }>;
  actionStateForm: (name: string, file: string) => Promise<FormData>;
  approveViaHttp: (input: {
    boqId: string;
    expectedApprovedBoqId: string | null;
  }) => Promise<string>;
};

// Disposable local fixtures only: never reads .env or a production connection.
export async function smokeProjectOrders({
  request,
  login,
  post,
  actionStateForm,
  approveViaHttp,
}: Harness) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  const submit = async (
    name: string,
    file: string,
    values: Record<string, string>,
  ) =>
    post(
      file.includes('boq') ? '/boq' : '/projects',
      await actionStateForm(name, file),
      values,
    );
  const orderAction = (values: Record<string, string>) =>
    submit('saveProjectOrder', 'app/actions/project-orders.ts', values);
  const project = async (id = 'qty-project') =>
    (
      await db.query(
        `SELECT *,to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS version FROM "Project" WHERE id=$1`,
        [id],
      )
    ).rows[0];
  const pack = async (code: string) =>
    (
      await db.query(
        `SELECT *,to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS version FROM "ProjectPackage" WHERE "projectId"='qty-project' AND code=$1`,
        [code],
      )
    ).rows[0];
  const latest = async () =>
    (
      await db.query(
        `SELECT * FROM "Boq" WHERE "projectId"='qty-project' ORDER BY version DESC LIMIT 1`,
      )
    ).rows[0];
  const items = async (boqId: string) =>
    (
      await db.query(
        `SELECT *,quantity::text AS qty,"lineTotal"::text AS total FROM "BoqItem" WHERE "boqId"=$1 ORDER BY "sortOrder"`,
        [boqId],
      )
    ).rows;
  const stock = async () =>
    (
      await db.query(
        `SELECT quantity::text AS qty FROM "WarehouseItem" WHERE id='qty-stock'`,
      )
    ).rows[0].qty;
  const orderValues = async (
    code: string,
    quantity: string,
    unit: string,
    name = code,
  ) => ({
    projectId: 'qty-project',
    projectUpdatedAt: (await project()).version,
    id: '',
    updatedAt: '',
    code,
    name,
    quantity,
    unit,
    siteId: '',
  });
  const editValues = async (code: string, quantity: string, unit?: string) => {
    const row = await pack(code);
    return {
      ...(await orderValues(code, quantity, unit ?? row.unit, row.name)),
      id: row.id,
      updatedAt: row.version,
    };
  };
  const revise = async (boqId: string, expectedVersion: number) =>
    submit('refreshOrderBoqRevision', 'app/actions/boq-order-revision.ts', {
      projectId: 'qty-project',
      boqId,
      expectedVersion: String(expectedVersion),
      confirm: 'yes',
    });
  try {
    await db.query(`INSERT INTO "Project" (id,code,name,status,phase,"progressPct","actualFinish","updatedAt") VALUES
      ('qty-project','QTY-PROJECT','Quantity basis integration','ACTIVE','PLANNING',0,NULL,now()),
      ('qty-closed','QTY-CLOSED','Closed quantity history','CLOSED','CLOSED',100,'2026-12-15',now()),
      ('qty-other','QTY-OTHER','Other order project','ACTIVE','PLANNING',0,NULL,now());
      INSERT INTO "ProjectSite" (id,"projectId",code,name,"updatedAt") VALUES ('qty-foreign-site','qty-other','FOREIGN','Other site',now());
      INSERT INTO "WarehouseItem" (id,code,"normalizedCode",description,unit,quantity,"updatedAt") VALUES ('qty-stock','QTY-MCB','QTY-MCB','MCB for order tests','PCS',100,now());`);
    await login('smoke-pm');
    const first = await orderValues('QTY-EMS', '5', 'UNIT', 'EMS Monitoring');
    assert.ok(
      (await orderAction(first)).text.includes('Rincian pesanan tersimpan'),
    );
    const audits = (
      await db.query(
        `SELECT count(*)::text AS n FROM "AuditLog" WHERE "entityType"='ProjectPackage' AND "projectId"='qty-project'`,
      )
    ).rows[0].n;
    assert.ok(
      (await orderAction(first)).text.includes('tidak dibuat dua kali'),
    );
    assert.equal(
      (
        await db.query(
          `SELECT count(*)::text AS n FROM "AuditLog" WHERE "entityType"='ProjectPackage' AND "projectId"='qty-project'`,
        )
      ).rows[0].n,
      audits,
    );
    assert.ok(
      (
        await orderAction(
          await orderValues('QTY-PANEL', '2', 'SET', 'Panel Rectifier'),
        )
      ).text.includes('Rincian pesanan tersimpan'),
    );
    const countBefore = (
      await db.query(`SELECT count(*)::text AS n FROM "ProjectPackage"`)
    ).rows[0].n;
    const bad = await orderAction({
      ...(await orderValues('QTY-BAD', '1', 'UNIT')),
      siteId: 'qty-foreign-site',
    });
    assert.ok(bad.text.includes('Site harus berasal'));
    assert.equal(
      (await db.query(`SELECT count(*)::text AS n FROM "ProjectPackage"`))
        .rows[0].n,
      countBefore,
    );
    assert.ok(
      (
        await orderAction({
          ...(await orderValues('QTY-INVALID', 'abc', 'UNIT')),
        })
      ).text.includes('desimal'),
    );
    const closedBefore = await project('qty-closed');
    assert.ok(
      (
        await orderAction({
          ...(await orderValues('QTY-HISTORY', '3', 'UNIT')),
          projectId: 'qty-closed',
          projectUpdatedAt: closedBefore.version,
        })
      ).text.includes('Rincian pesanan tersimpan'),
    );
    const closedAfter = await project('qty-closed');
    for (const key of [
      'status',
      'phase',
      'progressPct',
      'actualFinish',
      'budgetValue',
      'actualCost',
    ])
      assert.deepEqual(
        closedAfter[key],
        closedBefore[key],
        `Closed metadata preserves ${key}`,
      );
    // Closed legacy metadata remains editable, while completed operational scope
    // must be reopened before a new order or quantity/unit change is introduced.
    await db.query(`INSERT INTO "Project" (id,code,name,status,phase,"progressPct","actualFinish","updatedAt") VALUES ('qty-closed-ops','QTY-CLOSED-OPS','Closed operational quantity','CLOSED','CLOSED',100,'2026-12-15',now());
      INSERT INTO "ProjectPackage" (id,"projectId",code,name,unit,quantity,"requiredPhases","updatedAt") VALUES ('qty-closed-pack','qty-closed-ops','QTY-COMPLETE','Completed production order','UNIT',1,ARRAY['PRODUCTION'],now());
      INSERT INTO "Milestone" (id,"projectId","packageId",title,phase,"plannedDate",status,"targetQty","actualQty","acceptedQty","actualStart","actualFinish","progressPct","completedAt",details,"updatedAt") VALUES ('qty-closed-batch','qty-closed-ops','qty-closed-pack','Completed quantity batch','PRODUCTION','2026-12-15','COMPLETED',1,1,0,'2026-12-14','2026-12-15',100,'2026-12-15','{}'::jsonb,now());`);
    const closedOperationalValues = async () => ({
      projectId: 'qty-closed-ops',
      projectUpdatedAt: (await project('qty-closed-ops')).version,
      id: 'qty-closed-pack',
      updatedAt: String(
        (
          await db.query(
            `SELECT to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS version FROM "ProjectPackage" WHERE id='qty-closed-pack'`,
          )
        ).rows[0].version,
      ),
      code: 'QTY-COMPLETE',
      name: 'Completed production order',
      quantity: '1',
      unit: 'UNIT',
      siteId: '',
    });
    const closedOperationalSnapshot = async () =>
      (
        await db.query(`SELECT p.status,p.phase,p."progressPct"::text AS progress,p."updatedAt",pack.quantity::text AS quantity,pack.unit,pack."updatedAt" AS "packageUpdatedAt",
          (SELECT count(*)::text FROM "ProjectPackage" WHERE "projectId"=p.id) AS packages,
          (SELECT count(*)::text FROM "AuditLog" WHERE "projectId"=p.id) AS audits
          FROM "Project" p JOIN "ProjectPackage" pack ON pack."projectId"=p.id WHERE p.id='qty-closed-ops' AND pack.id='qty-closed-pack'`)
      ).rows[0];
    const closedOperationalBefore = await closedOperationalSnapshot();
    for (const changes of [
      { quantity: '2' },
      { unit: 'SET' },
      { id: '', updatedAt: '', code: 'QTY-CLOSED-NEW' },
    ]) {
      assert.ok(
        (
          await orderAction({
            ...(await closedOperationalValues()),
            ...changes,
          })
        ).text.includes('Buka kembali proyek'),
      );
      assert.deepEqual(
        await closedOperationalSnapshot(),
        closedOperationalBefore,
        'Rejected Closed scope changes preserve project, package and audit state',
      );
    }
    const closedCorrection = {
      ...(await closedOperationalValues()),
      name: 'Corrected completed production order',
    };
    assert.ok(
      (await orderAction(closedCorrection)).text.includes(
        'Rincian pesanan tersimpan',
      ),
    );
    assert.ok(
      (await orderAction(closedCorrection)).text.includes(
        'tidak dibuat dua kali',
      ),
    );
    const correctedSnapshot = await closedOperationalSnapshot();
    assert.equal(correctedSnapshot.quantity, '1.0000');
    assert.equal(correctedSnapshot.unit, 'UNIT');
    assert.equal(correctedSnapshot.status, 'CLOSED');
    assert.equal(correctedSnapshot.packages, '1');
    assert.equal(correctedSnapshot.audits, '1');
    const stale = await editValues('QTY-EMS', '6');
    assert.ok(
      (await orderAction(await editValues('QTY-PANEL', '2.5'))).text.includes(
        'Rincian pesanan tersimpan',
      ),
    );
    assert.ok((await orderAction(stale)).text.includes('sudah berubah'));
    await orderAction(await editValues('QTY-PANEL', '2'));
    const ems = await pack('QTY-EMS'),
      panel = await pack('QTY-PANEL');
    const manualRows = [
      {
        itemNo: '1',
        itemCode: 'QTY-MCB',
        itemType: 'MATERIAL',
        description: 'MCB shared by two orders',
        unit: 'PCS',
        quantity: '999',
        unitPrice: '10000',
        quantityBasis: 'PER_ORDER_UNIT',
        orderAllocations: [
          {
            packageId: ems.id,
            quantityPerUnit: '2',
            orderQuantity: '999',
            packageName: 'FORGED',
          },
          { packageId: panel.id, quantityPerUnit: '3' },
        ],
      },
      {
        itemNo: '2',
        itemCode: null,
        itemType: 'SERVICE',
        description: 'Fixed testing service',
        unit: 'LS',
        quantity: '1',
        unitPrice: '5000',
      },
    ];
    const manual = await submit('saveManualBoq', 'app/actions/boq-manual.ts', {
      projectId: 'qty-project',
      expectedVersion: '0',
      manualRows: JSON.stringify(manualRows),
      confirm: 'yes',
    });
    assert.ok(
      manual.text.includes('tersimpan sebagai Draft'),
      manual.text.slice(-500),
    );
    const v1 = await latest();
    const firstItems = await items(v1.id);
    assert.equal(firstItems[0].qty, '16.0000');
    assert.equal(firstItems[0].orderAllocations[0].orderQuantity, '5.0000');
    assert.ok(!JSON.stringify(firstItems).includes('FORGED'));
    await orderAction(await editValues('QTY-EMS', '6'));
    await approveViaHttp({ boqId: v1.id, expectedApprovedBoqId: null });
    assert.equal((await latest()).status, 'DRAFT');
    assert.equal((await project()).budgetValue, '0.00');
    assert.equal(
      (
        await db.query(
          `SELECT count(*)::text AS n FROM "Material" WHERE "projectId"='qty-project'`,
        )
      ).rows[0].n,
      '0',
    );
    assert.ok((await revise(v1.id, 1)).text.includes('Draft revisi kebutuhan'));
    const v2 = await latest();
    assert.equal(v2.version, 2);
    assert.equal((await items(v2.id))[0].qty, '18.0000');
    assert.equal((await items(v2.id))[1].qty, '1.0000');
    assert.ok((await revise(v1.id, 1)).text.includes('sudah tersimpan'));
    await approveViaHttp({ boqId: v2.id, expectedApprovedBoqId: null });
    assert.equal((await latest()).status, 'APPROVED');
    assert.equal((await project()).budgetValue, '185000.00');
    assert.equal(await stock(), '100.0000');
    const materialBefore = (
      await db.query(
        `SELECT id,"requiredQty"::text AS qty FROM "Material" WHERE "projectId"='qty-project' AND code='QTY-MCB'`,
      )
    ).rows[0];
    assert.equal(materialBefore.qty, '18.0000');
    await orderAction(await editValues('QTY-EMS', '7'));
    assert.equal((await project()).budgetValue, '185000.00');
    assert.equal((await items(v2.id))[0].qty, '18.0000');
    assert.equal(
      (
        await db.query(
          `SELECT "requiredQty"::text AS qty FROM "Material" WHERE id=$1`,
          [materialBefore.id],
        )
      ).rows[0].qty,
      '18.0000',
    );
    const page = await (await request('/boq?projectId=qty-project')).text();
    assert.ok(page.includes('item memakai jumlah pesanan yang sudah berubah'));
    assert.ok(
      (
        await orderAction(await editValues('QTY-EMS', '7', 'PCS'))
      ).text.includes('Satuan dikunci'),
    );
    await db.query(
      `INSERT INTO "Milestone" (id,"projectId","packageId",title,phase,"plannedDate",status,"targetQty","actualQty","acceptedQty","actualStart",details,"progressPct","updatedAt") VALUES ('qty-batch','qty-project',$1,'Allocated batch','PRODUCTION','2026-12-17','UPCOMING',4,3,0,'2026-12-16','{}'::jsonb,75,now())`,
      [ems.id],
    );
    assert.ok(
      (await orderAction(await editValues('QTY-EMS', '3'))).text.includes(
        'melebihi jumlah paket',
      ),
    );
    await revise(v2.id, 2);
    const v3 = await latest();
    assert.equal(v3.version, 3);
    assert.equal((await items(v3.id))[0].qty, '20.0000');
    const service = (await items(v3.id))[1];
    const manifest = JSON.parse(
      await readFile(
        new URL(
          '../.next/server/server-reference-manifest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    const removalEntry = Object.entries(manifest.node).find(
      ([, value]) =>
        (value as { exportedName?: string }).exportedName ===
        'removeBoqItemAction',
    );
    assert.ok(removalEntry);
    const removalResponse = await request('/boq', {
      method: 'POST',
      headers: {
        'Next-Action': removalEntry[0],
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body: JSON.stringify([
        {
          boqId: v3.id,
          itemId: service.id,
          expectedLatestVersion: 3,
          reason: 'Correct test service scope',
          confirm: 'yes',
          requestId: randomUUID(),
        },
      ]),
    });
    const removalText = await removalResponse.text();
    assert.ok(removalText.includes('Draft koreksi'), removalText.slice(-500));
    const v4 = await latest();
    assert.equal(v4.version, 4);
    const kept = await items(v4.id);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].quantityBasis, 'PER_ORDER_UNIT');
    assert.deepEqual(
      kept[0].orderAllocations,
      (await items(v3.id))[0].orderAllocations,
    );
    await approveViaHttp({ boqId: v4.id, expectedApprovedBoqId: v2.id });
    assert.equal((await latest()).status, 'APPROVED');
    assert.equal((await project()).budgetValue, '200000.00');
    assert.equal(await stock(), '100.0000');
    const mat = (
      await db.query(
        `SELECT id,"requiredQty"::text AS qty FROM "Material" WHERE "projectId"='qty-project' AND code='QTY-MCB'`,
      )
    ).rows[0];
    assert.equal(mat.id, materialBefore.id);
    assert.equal(mat.qty, '20.0000');
    await orderAction(await editValues('QTY-EMS', '6'));
    await revise(v4.id, 4);
    assert.equal((await latest()).version, 5);
    assert.equal((await items((await latest()).id))[0].qty, '18.0000');
    const deniedValues = await editValues('QTY-EMS', '8'),
      deniedBody = await actionStateForm(
        'saveProjectOrder',
        'app/actions/project-orders.ts',
      );
    const reviseBody = await actionStateForm(
      'refreshOrderBoqRevision',
      'app/actions/boq-order-revision.ts',
    );
    await login('smoke-viewer');
    assert.ok(
      (await post('/projects', deniedBody, deniedValues)).text.includes(
        'hanya untuk Admin',
      ),
    );
    assert.ok(
      (
        await post('/boq', reviseBody, {
          projectId: 'qty-project',
          boqId: (await latest()).id,
          expectedVersion: '5',
          confirm: 'yes',
        })
      ).text.includes('hanya untuk Admin'),
    );
    assert.equal((await pack('QTY-EMS')).quantity, '6.0000');
    assert.equal(await stock(), '100.0000');
    const hidden = await (await request('/boq?projectId=qty-project')).text();
    assert.ok(!hidden.includes('MCB shared by two orders'));
    await login('smoke-admin');
    assert.ok(
      (await orderAction(await editValues('QTY-EMS', '7'))).text.includes(
        'Rincian pesanan tersimpan',
      ),
    );
    console.log(
      'PASS project orders: Admin/PM metadata, Closed legacy preservation and operational scope guards, exact multi-order BoQ totals, stale approval denial, reviewed revisions/retry, immutable baseline/budget/stock until approval, correction metadata, same-SKU material reconciliation, unit/allocated-quantity guards and Viewer isolation',
    );
  } finally {
    await db.end();
  }
}
