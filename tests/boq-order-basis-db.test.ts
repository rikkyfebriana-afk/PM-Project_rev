import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('order basis migration preserves legacy quantities and enforces exact scoped immutable snapshots', async () => {
  const db = await PGlite.create();
  try {
    const root = new URL('../prisma/migrations/', import.meta.url);
    const folders = (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const folder of folders.filter(
      (name) => name !== '20261217090000_boq_order_quantity_basis',
    ))
      await db.exec(
        await readFile(new URL(`${folder}/migration.sql`, root), 'utf8'),
      );
    await db.exec(`INSERT INTO "Project" (id,code,name,"updatedAt") VALUES ('basis-p','BASIS-P','Basis project',now()),('basis-other','BASIS-OTHER','Other project',now());
      INSERT INTO "ProjectPackage" (id,"projectId",code,name,unit,quantity,"requiredPhases","updatedAt") VALUES ('basis-order','basis-p','ORDER-1','EMS','UNIT',5,ARRAY['PRODUCTION'],now()),('basis-foreign','basis-other','OTHER-ORDER','Other','UNIT',2,ARRAY['PRODUCTION'],now());
      INSERT INTO "Boq" (id,"projectId",version,status,"updatedAt") VALUES ('basis-legacy','basis-p',1,'DRAFT',now()),('basis-new','basis-p',2,'DRAFT',now());
      INSERT INTO "BoqItem" (id,"boqId","itemNo",description,unit,quantity,"unitPrice","lineTotal") VALUES ('basis-legacy-item','basis-legacy','1','Legacy','PCS',7,10,70);
      UPDATE "Boq" SET status='APPROVED' WHERE id='basis-legacy';`);
    await db.exec(
      await readFile(
        new URL('20261217090000_boq_order_quantity_basis/migration.sql', root),
        'utf8',
      ),
    );
    const legacy = await db.query(
      `SELECT quantity::text,"quantityBasis","orderAllocations" FROM "BoqItem" WHERE id='basis-legacy-item'`,
    );
    assert.deepEqual(legacy.rows[0], {
      quantity: '7.0000',
      quantityBasis: 'TOTAL',
      orderAllocations: null,
    });
    const allocation = {
      packageId: 'basis-order',
      packageCode: 'ORDER-1',
      packageName: 'EMS',
      packageUnit: 'UNIT',
      orderQuantity: '5.0000',
      quantityPerUnit: '2.0000',
    };
    async function insert(id: string, allocations: unknown, total = '10') {
      return db.query(
        `INSERT INTO "BoqItem" (id,"boqId","itemNo",description,unit,quantity,"unitPrice","lineTotal","quantityBasis","orderAllocations") VALUES ($1,'basis-new',$1,'MCB','PCS',$3,10,$3::numeric*10,'PER_ORDER_UNIT',$2::jsonb)`,
        [id, JSON.stringify(allocations), total],
      );
    }
    await assert.rejects(
      insert('foreign', [{ ...allocation, packageId: 'basis-foreign' }]),
    );
    await assert.rejects(insert('duplicate', [allocation, allocation], '20'));
    await assert.rejects(insert('wrong-total', [allocation], '9'));
    await assert.rejects(
      insert(
        'fraction',
        [{ ...allocation, orderQuantity: '0.0001', quantityPerUnit: '0.0001' }],
        '0.0001',
      ),
    );
    await assert.rejects(
      insert('missing-field', [{ packageId: 'basis-order' }]),
    );
    await insert('basis-valid', [allocation]);
    await db.exec(
      `UPDATE "ProjectPackage" SET quantity=6 WHERE id='basis-order'`,
    );
    assert.equal(
      (
        await db.query<{ quantity: string }>(
          `SELECT quantity::text FROM "BoqItem" WHERE id='basis-valid'`,
        )
      ).rows[0].quantity,
      '10.0000',
    );
    await assert.rejects(
      db.exec(`UPDATE "ProjectPackage" SET unit='SET' WHERE id='basis-order'`),
    );
    await assert.rejects(
      db.exec(`DELETE FROM "ProjectPackage" WHERE id='basis-order'`),
    );
    await db.exec(
      `UPDATE "Boq" SET status='SUPERSEDED' WHERE id='basis-legacy';UPDATE "Boq" SET status='APPROVED' WHERE id='basis-new'`,
    );
    await assert.rejects(
      db.exec(
        `UPDATE "BoqItem" SET "orderAllocations"='[]'::jsonb WHERE id='basis-valid'`,
      ),
    );
    await assert.rejects(
      db.exec(`DELETE FROM "BoqItem" WHERE id='basis-valid'`),
    );
    const rls = await db.query<{ enabled: boolean }>(
      `SELECT relrowsecurity AS enabled FROM pg_class WHERE relname='BoqItem'`,
    );
    assert.equal(rls.rows[0].enabled, true);
  } finally {
    await db.close();
  }
});
