import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
  approveViaHttp: (input: {
    boqId: string;
    expectedApprovedBoqId: string | null;
  }) => Promise<string>;
  post: (
    path: string,
    body: FormData,
    values: Record<string, string>,
  ) => Promise<{ status: number; text: string }>;
  actionStateForm: (name: string, file: string) => Promise<FormData>;
};
export async function smokeBoqRemoval({
  request,
  login,
  approveViaHttp,
  post,
  actionStateForm,
}: Harness) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  const manifest = JSON.parse(
    await readFile(
      new URL(
        '../.next/server/server-reference-manifest.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const action = Object.entries(manifest.node).find(
    ([, value]) =>
      (value as { exportedName?: string }).exportedName ===
      'removeBoqItemAction',
  );
  assert.ok(action, 'Removal server action must be compiled');
  const remove = async (payload: object) => {
    const response = await request('/boq', {
      method: 'POST',
      headers: {
        'Next-Action': action[0],
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body: JSON.stringify([payload]),
    });
    assert.equal(response.status, 200);
    return response.text();
  };
  const revision = async () =>
    (
      await db.query(
        `SELECT id,version,status FROM "Boq" WHERE "projectId"='remove-project' ORDER BY version DESC LIMIT 1`,
      )
    ).rows[0];
  const budget = async () =>
    (
      await db.query(
        `SELECT "budgetValue"::text AS value FROM "Project" WHERE id='remove-project'`,
      )
    ).rows[0].value;
  const material = async () =>
    (
      await db.query(
        `SELECT *,to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS version FROM "Material" WHERE id='remove-material'`,
      )
    ).rows[0];
  try {
    // Approval must apply the same procurement guard to ordinary revisions as
    // to the dedicated removal action, without relying on a removal audit row.
    await db.query(`
      INSERT INTO "Project" (id,code,name,"budgetValue","actualCost","costOpeningBalance","updatedAt")
      VALUES ('omit-project','OMIT-QA','Revision omission guard',1010,25,25,now());
      INSERT INTO "Boq" (id,"projectId",version,"updatedAt") VALUES ('omit-approved','omit-project',1,now());
      INSERT INTO "BoqItem" (id,"boqId","itemNo","itemCode","itemType",description,unit,quantity,"unitPrice","lineTotal")
      VALUES ('omit-material-item','omit-approved','1','OMIT-SKU','MATERIAL','Consumed material','PCS',10,100,1000),
             ('omit-service-item','omit-approved','2',NULL,'SERVICE','Installation','LOT',1,10,10);
      UPDATE "Boq" SET status='APPROVED',"approvedAt"=now(),"approvedById"='smoke-admin' WHERE id='omit-approved';
      INSERT INTO "Material" (id,"projectId","boqItemId",code,"normalizedCode",description,unit,"requiredQty","updatedAt")
      VALUES ('omit-material','omit-project','omit-material-item','OMIT-SKU','OMIT-SKU','Consumed material','PCS',10,now());
      INSERT INTO "ProjectPackage" (id,"projectId",code,name,unit,quantity,"requiredPhases","updatedAt")
      VALUES ('omit-order','omit-project','OMIT-ORDER','Order for refreshed revisions','UNIT',1,ARRAY['PRODUCTION'],now());
    `);
    const latestOmission = async () =>
      (
        await db.query(
          `SELECT id,version,status FROM "Boq" WHERE "projectId"='omit-project' ORDER BY version DESC LIMIT 1`,
        )
      ).rows[0];
    const omissionSnapshot = async () =>
      (
        await db.query(`
          SELECT p."budgetValue"::text,p."actualCost"::text,p."updatedAt",
            b.id AS "approvedId",b.status AS "approvedStatus",b."approvedAt",b."approvedById",
            m."boqItemId",m."isActive",m."requiredQty"::text,m."orderedQty"::text,
            m."receivedQty"::text,m."installedQty"::text,m."warehouseIssuedQty"::text,m.status,
            (SELECT count(*)::text FROM "AuditLog" WHERE "projectId"=p.id AND action='BOQ_APPROVED') AS "approvalAudits"
          FROM "Project" p JOIN "Boq" b ON b.id='omit-approved'
          JOIN "Material" m ON m.id='omit-material' WHERE p.id='omit-project'
        `)
      ).rows[0];
    await login('smoke-pm');
    for (const source of ['manual', 'import', 'refresh'] as const) {
      for (const [field, ordered, received, installed, issued] of [
        ['ordered', 1, 0, 0, 0],
        ['received', 0, 1, 0, 0],
        ['installed', 0, 1, 1, 0],
        ['warehouse-issued', 0, 1, 0, 1],
      ] as const) {
        await db.query(
          `UPDATE "Material" SET "orderedQty"=$1,"receivedQty"=$2,"installedQty"=$3,"warehouseIssuedQty"=$4 WHERE id='omit-material'`,
          [ordered, received, installed, issued],
        );
        const latest = await latestOmission();
        const description = `Omission regression ${source} ${field}`;
        if (source !== 'import') {
          const result = await post(
            '/boq',
            await actionStateForm('saveManualBoq', 'app/actions/boq-manual.ts'),
            {
              projectId: 'omit-project',
              expectedVersion: String(latest.version),
              manualRows: JSON.stringify([
                {
                  itemNo: '2',
                  itemCode: null,
                  itemType: 'SERVICE',
                  description,
                  unit: 'LOT',
                  quantity: '1',
                  unitPrice: '10',
                  ...(source === 'refresh'
                    ? {
                        quantityBasis: 'PER_ORDER_UNIT',
                        orderAllocations: [
                          { packageId: 'omit-order', quantityPerUnit: '1' },
                        ],
                      }
                    : {}),
                },
              ]),
              confirm: 'yes',
            },
          );
          assert.equal(result.status, 200);
          assert.ok(result.text.includes('tersimpan sebagai Draft'));
          if (source === 'refresh') {
            await db.query(
              `UPDATE "ProjectPackage" SET quantity=quantity+1 WHERE id='omit-order'`,
            );
            const staleDraft = await latestOmission();
            const refreshed = await post(
              '/boq',
              await actionStateForm(
                'refreshOrderBoqRevision',
                'app/actions/boq-order-revision.ts',
              ),
              {
                projectId: 'omit-project',
                boqId: staleDraft.id,
                expectedVersion: String(staleDraft.version),
                confirm: 'yes',
              },
            );
            assert.equal(refreshed.status, 200);
            assert.ok(refreshed.text.includes('Draft revisi kebutuhan'));
          }
        } else {
          // Import storage is intentionally disconnected in this local harness.
          // Seed the exact imported draft/document/audit shape, then exercise the
          // real approval boundary without contacting external storage.
          const id = `omit-import-${field}`;
          await db.query(
            `UPDATE "Boq" SET status='SUPERSEDED' WHERE "projectId"='omit-project' AND status='DRAFT'`,
          );
          await db.query(
            `INSERT INTO "Document" (id,"projectId","uploadedById",category,status,"originalName",bucket,"objectKey","mimeType","sizeBytes")
             VALUES ($1,'omit-project','smoke-pm','BOQ','READY','Omission.xlsx','local-fixture',$1,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',100);`,
            [`${id}-document`],
          );
          await db.query(
            `INSERT INTO "Boq" (id,"projectId",version,"sourceHash","sourceDocumentId","sourceFileName","sourceSheetName","updatedAt")
             VALUES ($1,'omit-project',$2,$3,$4,'Omission.xlsx','BoQ Import',now())`,
            [id, latest.version + 1, createHash('sha256').update(id).digest('hex'), `${id}-document`],
          );
          await db.query(
            `INSERT INTO "BoqItem" (id,"boqId","itemNo","itemType",description,unit,quantity,"unitPrice","lineTotal")
             VALUES ($1,$2,'2','SERVICE',$3,'LOT',1,10,10)`,
            [`${id}-item`, id, description],
          );
          await db.query(
            `INSERT INTO "AuditLog" (id,"userId","projectId",action,"entityType","entityId")
             VALUES ($1,'smoke-pm','omit-project','BOQ_IMPORTED','Boq',$2)`,
            [`${id}-audit`, id],
          );
        }
        const draft = await latestOmission();
        const before = await omissionSnapshot();
        const rejected = await approveViaHttp({
          boqId: draft.id,
          expectedApprovedBoqId: 'omit-approved',
        });
        assert.ok(
          rejected.includes('rekonsiliasi'),
          `${source} revision must protect ${field} material`,
        );
        assert.deepEqual(
          await omissionSnapshot(),
          before,
          'Rejected approval must preserve the approved baseline, budget, actual cost and material supply',
        );
        assert.equal((await latestOmission()).status, 'DRAFT');
      }
    }
    await db.query(
      `UPDATE "Material" SET "orderedQty"=0,"receivedQty"=0,"installedQty"=0,"warehouseIssuedQty"=0 WHERE id='omit-material'`,
    );
    await approveViaHttp({
      boqId: (await latestOmission()).id,
      expectedApprovedBoqId: 'omit-approved',
    });
    assert.equal(
      (await latestOmission()).status,
      'APPROVED',
      'An omission can be approved after supply is reconciled',
    );
    assert.equal((await omissionSnapshot()).budgetValue, '50.00');
    assert.equal((await omissionSnapshot()).isActive, false);

    await db.query(
      `INSERT INTO "Project" (id,code,name,"budgetValue","updatedAt") VALUES ('remove-project','REMOVE-QA','QA BoQ removal project',120,now())`,
    );
    await db.query(
      `INSERT INTO "Boq" (id,"projectId",version,"updatedAt") VALUES ('remove-original','remove-project',1,now())`,
    );
    await db.query(
      `INSERT INTO "BoqItem" (id,"boqId","itemNo","itemCode","itemType",description,unit,quantity,"unitPrice","lineTotal") VALUES ('remove-item','remove-original','1','REMOVE-SKU','MATERIAL','QA wrong material','PCS',1,100,100),('remove-service','remove-original','2',NULL,'SERVICE','QA installation','LOT',1,20,20)`,
    );
    await db.query(
      `UPDATE "Boq" SET status='APPROVED',"approvedAt"=now(),"approvedById"='smoke-admin' WHERE id='remove-original'`,
    );
    await db.query(
      `INSERT INTO "Material" (id,"projectId","boqItemId",code,"normalizedCode",description,unit,"requiredQty","updatedAt") VALUES ('remove-material','remove-project','remove-item','REMOVE-SKU','REMOVE-SKU','QA wrong material','PCS',1,now())`,
    );
    const initial = await material();
    await db.query(
      `UPDATE "Project" SET status='CLOSED',phase='CLOSED',"progressPct"=100,"actualFinish"=current_date WHERE id='remove-project'`,
    );
    const payload = {
      materialId: 'remove-material',
      expectedMaterialUpdatedAt: initial.version,
      reason: 'Salah memasukkan material contoh',
      confirm: 'yes',
      requestId: randomUUID(),
    };
    await login('smoke-viewer');
    await remove(payload);
    assert.equal(
      (await revision()).version,
      1,
      'Viewer must not create corrections',
    );
    await login('smoke-pm');
    const closedMaterialPage = await (
      await request('/boq/materials?projectId=remove-project')
    ).text();
    assert.ok(
      closedMaterialPage.includes('aria-label="Hapus REMOVE-SKU dari BoQ"'),
      'Closed projects retain the explicit correction action',
    );
    for (const patch of [
      { confirm: 'no' },
      { reason: 'x' },
      { requestId: 'bad' },
      { expectedMaterialUpdatedAt: '2020-01-01T00:00:00.000Z' },
      { materialId: 'missing' },
    ]) {
      await remove({ ...payload, ...patch });
      assert.equal(
        (await revision()).version,
        1,
        'Invalid and stale removals do not mutate the BoQ',
      );
    }
    await db.query(
      `UPDATE "Material" SET "orderedQty"=1 WHERE id='remove-material'`,
    );
    await remove({
      ...payload,
      expectedMaterialUpdatedAt: (await material()).version,
    });
    assert.equal(
      (await revision()).version,
      1,
      'Committed procurement is protected',
    );
    await db.query(
      `UPDATE "Material" SET "orderedQty"=0 WHERE id='remove-material'`,
    );
    const removalRequest = {
      ...payload,
      expectedMaterialUpdatedAt: (await material()).version,
    };
    await remove(removalRequest);
    const draft = await revision();
    assert.equal(draft.version, 2);
    assert.equal(draft.status, 'DRAFT');
    assert.equal(await budget(), '120.00');
    assert.ok(
      (await material()).isActive,
      'Active baseline stays intact until approval',
    );
    assert.equal(
      Number(
        (
          await db.query(`SELECT count(*) FROM "BoqItem" WHERE "boqId"=$1`, [
            draft.id,
          ])
        ).rows[0].count,
      ),
      1,
    );
    const originalRows = await db.query(
      `SELECT id FROM "BoqItem" WHERE "boqId"='remove-original'`,
    );
    assert.equal(
      originalRows.rowCount,
      2,
      'Approved original rows remain immutable',
    );
    await remove(removalRequest);
    assert.equal(
      (await revision()).version,
      2,
      'A request retry cannot make a duplicate revision',
    );
    await remove({ ...removalRequest, reason: 'Reason changed after retry' });
    assert.equal((await revision()).version, 2);
    await remove({ ...removalRequest, requestId: randomUUID() });
    assert.equal(
      (await revision()).version,
      2,
      'A pending correction must not be silently replaced from the approved material list',
    );
    // A warehouse/supply update after draft creation must be rechecked at approval.
    await db.query(
      `UPDATE "Material" SET "receivedQty"=1 WHERE id='remove-material'`,
    );
    const rejected = await approveViaHttp({
      boqId: draft.id,
      expectedApprovedBoqId: 'remove-original',
    });
    assert.ok(rejected.includes('rekonsiliasi'));
    assert.equal(await budget(), '120.00');
    assert.equal((await revision()).status, 'DRAFT');
    await db.query(
      `UPDATE "Material" SET "receivedQty"=0 WHERE id='remove-material'`,
    );
    await approveViaHttp({
      boqId: draft.id,
      expectedApprovedBoqId: 'remove-original',
    });
    assert.equal(await budget(), '20.00');
    assert.equal((await material()).isActive, false);
    assert.equal(
      (await material()).boqItemId,
      'remove-item',
      'Historical material still links to its original item',
    );
    assert.equal((await revision()).status, 'APPROVED');
    assert.equal(
      (await db.query(`SELECT status FROM "Boq" WHERE id='remove-original'`))
        .rows[0].status,
      'SUPERSEDED',
    );
    const service = (
      await db.query(`SELECT id FROM "BoqItem" WHERE "boqId"=$1`, [draft.id])
    ).rows[0].id;
    await login('smoke-admin');
    await remove({
      boqId: draft.id,
      itemId: service,
      expectedLatestVersion: 2,
      reason: 'Koreksi item terakhir yang salah',
      confirm: 'yes',
      requestId: randomUUID(),
    });
    const empty = await revision();
    assert.equal(empty.version, 3);
    assert.equal(
      Number(
        (
          await db.query(`SELECT count(*) FROM "BoqItem" WHERE "boqId"=$1`, [
            empty.id,
          ])
        ).rows[0].count,
      ),
      0,
    );
    await approveViaHttp({ boqId: empty.id, expectedApprovedBoqId: draft.id });
    assert.equal(
      await budget(),
      '0.00',
      'Removing the last item yields an explicit zero baseline after approval',
    );
    const page = await (
      await request('/boq/materials?projectId=remove-project')
    ).text();
    assert.ok(
      page.includes('QA wrong material'),
      'Inactive history remains available',
    );
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "AuditLog" WHERE "projectId"='remove-project' AND action='BOQ_ITEM_REMOVAL_DRAFTED'`,
          )
        ).rows[0].count,
      ),
      2,
    );
    await db.query(
      `INSERT INTO "Boq" (id,"projectId",version,"updatedAt") VALUES ('remove-draft-source','remove-project',4,now())`,
    );
    await db.query(
      `INSERT INTO "BoqItem" (id,"boqId","itemNo","itemType",description,unit,quantity,"unitPrice","lineTotal") VALUES ('remove-draft-a','remove-draft-source','1','SERVICE','QA draft service A','LOT',1,10,10),('remove-draft-b','remove-draft-source','2','SERVICE','QA draft service B','LOT',1,20,20)`,
    );
    await Promise.all(
      ['remove-draft-a', 'remove-draft-b'].map((itemId) =>
        remove({
          boqId: 'remove-draft-source',
          itemId,
          expectedLatestVersion: 4,
          reason: 'Koreksi paralel item draft',
          confirm: 'yes',
          requestId: randomUUID(),
        }),
      ),
    );
    const copiedDraft = await revision();
    assert.equal(
      copiedDraft.version,
      5,
      'Competing deletions cannot silently overwrite each other',
    );
    assert.equal(
      Number(
        (
          await db.query(`SELECT count(*) FROM "BoqItem" WHERE "boqId"=$1`, [
            copiedDraft.id,
          ])
        ).rows[0].count,
      ),
      1,
    );
    assert.equal(
      (
        await db.query(
          `SELECT status FROM "Boq" WHERE id='remove-draft-source'`,
        )
      ).rows[0].status,
      'SUPERSEDED',
    );
    assert.equal(
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "BoqItem" WHERE "boqId"='remove-draft-source'`,
          )
        ).rows[0].count,
      ),
      2,
    );
    assert.equal(await budget(), '0.00');
    assert.equal(
      (await db.query(`SELECT status FROM "Project" WHERE id='remove-project'`))
        .rows[0].status,
      'CLOSED',
      'Corrections do not reopen a completed project',
    );
    console.log(
      'PASS BoQ removal: PM/Admin, Viewer denial, manual/import/refresh omission supply guards, unchanged baseline on rejection, reason/confirmation, stale inputs, retry safety, immutable history, approval race, exact budgets and last-item correction',
    );
  } finally {
    await db.end();
  }
}
