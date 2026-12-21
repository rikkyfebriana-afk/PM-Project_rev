import assert from 'node:assert/strict';
import pg from 'pg';

type Harness = {
  request: (path: string, init?: RequestInit) => Promise<Response>;
  login: (username: string) => Promise<string>;
  post: (
    path: string,
    form: FormData,
    values: Record<string, string>,
  ) => Promise<{ status: number; text: string }>;
  actionStateForm: (name: string, file: string) => Promise<FormData>;
};

export async function smokePoDocuments({
  request,
  login,
  post,
  actionStateForm,
}: Harness) {
  // This fixture never uses the configured application database or real storage.
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  try {
    await db.query(`INSERT INTO "Project" (id,code,name,"customerPoNumber","customerPoStatus","poValue","customerPoTax","updatedAt") VALUES
      ('po-doc-project','QA-PO-DOC','PO document deletion fixture','PO-DOC-001','RECEIVED',12345.67,1358.02,now()),
      ('po-doc-other-project','QA-PO-DOC-OTHER','Other document scope','PO-DOC-OTHER','RECEIVED',500,55,now());
      INSERT INTO "Document" (id,"projectId","uploadedById",category,status,"originalName",bucket,"objectKey","mimeType","sizeBytes") VALUES
      ('po-doc-first','po-doc-project','smoke-admin','PURCHASE_ORDER','READY','Same PO document.pdf','private','po-doc-first','application/pdf',100),
      ('po-doc-second','po-doc-project','smoke-admin','PURCHASE_ORDER','READY','Same PO document.pdf','private','po-doc-second','application/pdf',100),
      ('po-doc-third','po-doc-project','smoke-admin','PURCHASE_ORDER','READY','Closed PO document.pdf','private','po-doc-third','application/pdf',100),
      ('po-doc-fat','po-doc-project','smoke-admin','FAT','READY','Keep FAT evidence.pdf','private','po-doc-fat','application/pdf',100),
      ('po-doc-boq','po-doc-project','smoke-admin','BOQ','READY','Keep BoQ source.pdf','private','po-doc-boq','application/pdf',100),
      ('po-doc-pending','po-doc-project','smoke-admin','PURCHASE_ORDER','PENDING','Pending PO.pdf','private','po-doc-pending','application/pdf',100),
      ('po-doc-other','po-doc-other-project','smoke-admin','PURCHASE_ORDER','READY','Other PO.pdf','private','po-doc-other','application/pdf',100);
      INSERT INTO "ViewerPermission" ("userId","projectId",scopes,"updatedAt") VALUES
      ('smoke-viewer','po-doc-project',ARRAY['PROJECT','PO','DOCUMENTS'],now());`);
    const projectSnapshot = async () =>
      (
        await db.query(
          `SELECT "poValue"::text,"customerPoTax"::text,"customerPoNumber","customerPoStatus",status,phase,"updatedAt" FROM "Project" WHERE id='po-doc-project'`,
        )
      ).rows[0];
    const docs = async () =>
      (
        await db.query(
          `SELECT id,"deletedAt" FROM "Document" WHERE id LIKE 'po-doc-%' ORDER BY id`,
        )
      ).rows;
    const auditCount = async () =>
      Number(
        (
          await db.query(
            `SELECT count(*) FROM "AuditLog" WHERE action='CUSTOMER_PO_DOCUMENT_DELETED' AND "projectId"='po-doc-project'`,
          )
        ).rows[0].count,
      );
    const documentList = async () => {
      const html = await (await request('/customer-po')).text();
      const article = html.match(
        /<article\b[^>]*id="po-detail-po-doc-project"[^>]*>([\s\S]*?)<\/article>/,
      )?.[1];
      assert.ok(article, 'PO detail must remain available');
      return article;
    };
    await login('smoke-admin');
    const deleteTemplate = await actionStateForm(
      'deleteCustomerPoDocument',
      'app/actions/customer-po.ts',
    );
    const remove = async (
      documentId: string,
      changes: Record<string, string> = {},
    ) => {
      const body = new FormData();
      for (const [key, value] of deleteTemplate) body.append(key, value);
      return post('/customer-po', body, {
        projectId: 'po-doc-project',
        documentId,
        confirm: 'yes',
        ...changes,
      });
    };
    const original = await projectSnapshot();
    const untouched = await docs();
    await login('smoke-viewer');
    const viewer = await documentList();
    assert.ok(viewer.includes('data-po-document-id="po-doc-first"'));
    assert.ok(!viewer.includes('aria-label="Hapus dokumen'));
    assert.ok(
      !(await remove('po-doc-first')).text.includes('berhasil dihapus'),
    );
    assert.deepEqual(await docs(), untouched);
    await login('smoke-pm');
    const manager = await documentList();
    assert.ok(
      manager.includes('aria-label="Hapus dokumen Same PO document.pdf"'),
    );
    for (const [id, changes] of [
      ['po-doc-first', { confirm: 'no' }],
      ['po-doc-first', { projectId: 'po-doc-other-project' }],
      ['po-doc-fat', {}],
      ['po-doc-boq', {}],
      ['po-doc-pending', {}],
      ['po-doc-other', {}],
      ['missing-po-doc', {}],
    ] as [string, Record<string, string>][]) {
      assert.ok(!(await remove(id, changes)).text.includes('berhasil dihapus'));
      assert.deepEqual(await docs(), untouched);
      assert.equal(await auditCount(), 0);
    }
    assert.ok((await remove('po-doc-first')).text.includes('berhasil dihapus'));
    assert.equal(await auditCount(), 1);
    const remaining = await documentList();
    assert.ok(!remaining.includes('data-po-document-id="po-doc-first"'));
    assert.ok(remaining.includes('data-po-document-id="po-doc-second"'));
    assert.ok(remaining.replace(/<!--.*?-->/g, '').includes('Dokumen PO (2)'));
    assert.equal(
      (await request('/api/documents/po-doc-first/download')).status,
      404,
    );
    assert.equal(
      (
        await request('/api/documents/po-doc-first/complete', {
          method: 'POST',
        })
      ).status,
      404,
    );
    assert.ok((await remove('po-doc-first')).text.includes('sudah dihapus'));
    assert.equal(await auditCount(), 1);
    assert.deepEqual(
      await projectSnapshot(),
      original,
      'Deleting a document must preserve PO values and its version',
    );
    const concurrent = await Promise.all([
      remove('po-doc-second'),
      remove('po-doc-second'),
    ]);
    assert.ok(concurrent.every((result) => result.text.includes('dihapus')));
    assert.equal(await auditCount(), 2);
    await login('smoke-admin');
    await db.query(
      `UPDATE "Project" SET status='CLOSED',phase='CLOSED',"progressPct"=100,"actualFinish"=current_date WHERE id='po-doc-project'`,
    );
    assert.ok((await remove('po-doc-third')).text.includes('berhasil dihapus'));
    assert.equal(await auditCount(), 3);
    assert.ok(
      (await documentList())
        .replace(/<!--.*?-->/g, '')
        .includes('Dokumen PO (0)'),
    );
    const retained = (
      await db.query(
        `SELECT id,status,"deletedAt" FROM "Document" WHERE id IN ('po-doc-fat','po-doc-boq','po-doc-pending','po-doc-other')`,
      )
    ).rows;
    assert.ok(retained.every((document) => !document.deletedAt));
    const history = (
      await db.query(
        `SELECT "userId","entityId",metadata FROM "AuditLog" WHERE action='CUSTOMER_PO_DOCUMENT_DELETED' AND "projectId"='po-doc-project' ORDER BY "createdAt"`,
      )
    ).rows;
    assert.equal(history[0].userId, 'smoke-pm');
    assert.equal(history[2].userId, 'smoke-admin');
    assert.equal(history[0].metadata.originalName, 'Same PO document.pdf');
    console.log(
      'PASS PO document deletion: Admin/PM, confirmation, per-ID duplicate names, Viewer denial, category/project isolation, concurrent retries, audit, download/complete 404, immediate list counts and immutable PO values',
    );
  } finally {
    await db.end();
  }
}
