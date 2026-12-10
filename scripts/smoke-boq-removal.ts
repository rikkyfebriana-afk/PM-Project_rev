import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
  approveViaHttp: (input: {
    boqId: string;
    expectedApprovedBoqId: string | null;
  }) => Promise<string>;
};
export async function smokeBoqRemoval({
  request,
  login,
  approveViaHttp,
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
      'PASS BoQ removal: PM/Admin, Viewer denial, reason/confirmation, stale inputs, procurement guard, retry safety, immutable history, approval race, exact budgets and last-item correction',
    );
  } finally {
    await db.end();
  }
}
