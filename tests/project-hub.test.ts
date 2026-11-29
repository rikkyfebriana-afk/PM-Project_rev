import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  projectSiteSchema,
  projectPackageSchema,
  packageOperationSchema,
} from '../lib/project-hub/validation.ts';
import {
  operationProgress,
  validatePackageQuantities,
} from '../lib/project-hub/model.ts';

const packageInput = () => ({
  id: '',
  updatedAt: '',
  projectId: 'project',
  siteId: '',
  code: '  ｐａｎｅｌ－１  ',
  name: 'Panel utama',
  unit: ' pcs ',
  quantity: '10',
  serialNumbers: 'A01–A10',
  responsible: 'Rikky',
  template: 'INSTALLATION',
  requiredPhases: JSON.stringify([
    'PRODUCTION',
    'FAT',
    'DELIVERY',
    'INSTALLATION',
    'BAST',
  ]),
  plannedStart: '2026-11-01',
  plannedFinish: '2026-11-30',
  notes: '',
});
const operationInput = () => ({
  id: '',
  updatedAt: '',
  projectId: 'project',
  requestId: randomUUID(),
  packageId: 'package',
  planTaskId: '',
  phase: 'PRODUCTION',
  title: 'Batch panel',
  plannedStart: '2026-11-01',
  plannedDate: '2026-11-30',
  actualStart: '2026-11-01',
  actualFinish: '',
  targetQty: '10',
  actualQty: '4',
  acceptedQty: '0',
  progressPct: '40',
  status: 'UPCOMING',
  notes: '',
  referenceNo: '',
  responsible: 'Tim produksi',
  reopenReason: '',
  details: '{}',
});
const row = (
  phase: string,
  targetQty: string,
  actualQty: string,
  acceptedQty = '0',
) => ({ phase, targetQty, actualQty, acceptedQty });

test('project sites and packages normalize identity, preserve exact quantities and validate schedule/version', () => {
  const site = projectSiteSchema.parse({
    id: '',
    projectId: 'project',
    updatedAt: '',
    code: '  site-a ',
    name: 'Site Bekasi',
  });
  assert.equal(site.code, 'SITE-A');
  const pkg = projectPackageSchema.parse(packageInput());
  assert.equal(pkg.code, 'PANEL-1');
  assert.equal(pkg.unit, 'PCS');
  assert.equal(pkg.quantity, '10.0000');
  assert.equal(
    projectPackageSchema.safeParse({
      ...packageInput(),
      plannedFinish: '2026-10-01',
    }).success,
    false,
  );
  assert.equal(
    projectPackageSchema.safeParse({
      ...packageInput(),
      id: 'old',
      updatedAt: 'yesterday',
    }).success,
    false,
  );
  for (const quantity of [
    '0',
    '-1',
    '1e5',
    '1,5',
    '1.00001',
    '100000000000000',
  ])
    assert.equal(
      projectPackageSchema.safeParse({ ...packageInput(), quantity }).success,
      false,
    );
  assert.equal(
    projectPackageSchema.safeParse({
      ...packageInput(),
      requiredPhases: '["UNKNOWN"]',
    }).success,
    false,
  );
});
test('batch realization uses measurable completion, actual dates and complete checklists', () => {
  assert.equal(
    packageOperationSchema.safeParse(operationInput()).success,
    true,
  );
  for (const change of [
    { actualQty: '11' },
    { acceptedQty: '1' },
    { status: 'COMPLETED' },
    { actualStart: '' },
    { actualFinish: '2026-10-01' },
    { details: 'invalid' },
  ])
    assert.equal(
      packageOperationSchema.safeParse({ ...operationInput(), ...change })
        .success,
      false,
    );
  const finished = {
    ...operationInput(),
    actualQty: '10',
    actualFinish: '2026-11-25',
    status: 'COMPLETED',
  };
  assert.equal(packageOperationSchema.safeParse(finished).success, true);
  assert.equal(
    packageOperationSchema.safeParse({
      ...finished,
      details: JSON.stringify({
        checklist: [{ title: 'QC internal', done: false }],
      }),
    }).success,
    false,
  );
  assert.equal(
    packageOperationSchema.safeParse({
      ...operationInput(),
      phase: 'FAT',
      details: JSON.stringify({ testResult: 'REWORK' }),
    }).success,
    false,
  );
  assert.equal(packageOperationSchema.safeParse({...finished,phase:'FAT',details:JSON.stringify({testResult:'PARTIAL'})}).success,false);
});
test('package quantities enforce per-phase allocation and sequential partial handovers', () => {
  const phases = ['PRODUCTION', 'FAT', 'DELIVERY', 'INSTALLATION', 'BAST'];
  const rows = [
    row('PRODUCTION', '10', '8'),
    row('FAT', '10', '6'),
    row('DELIVERY', '4', '4', '3'),
    row('DELIVERY', '6', '0'),
    row('INSTALLATION', '10', '2'),
    row('BAST', '10', '1'),
  ];
  assert.doesNotThrow(() => validatePackageQuantities('10', phases, rows));
  assert.throws(
    () =>
      validatePackageQuantities('10', phases, [
        ...rows,
        row('DELIVERY', '1', '0'),
      ]),
    /target/,
  );
  assert.throws(
    () =>
      validatePackageQuantities(
        '10',
        phases,
        rows.map((item) =>
          item.phase === 'PRODUCTION' ? { ...item, actualQty: '5' } : item,
        ),
      ),
    /FAT/,
  );
  assert.throws(
    () =>
      validatePackageQuantities(
        '10',
        phases,
        rows.map((item) =>
          item.phase === 'INSTALLATION' ? { ...item, actualQty: '4' } : item,
        ),
      ),
    /INSTALLATION/,
  );
  assert.throws(
    () =>
      validatePackageQuantities(
        '10',
        phases,
        rows.map((item) =>
          item.phase === 'BAST' ? { ...item, actualQty: '3' } : item,
        ),
      ),
    /BAST/,
  );
  assert.doesNotThrow(() =>
    validatePackageQuantities(
      '5',
      ['DELIVERY'],
      [row('DELIVERY', '5', '5', '5')],
    ),
  );
});
test('delivery progress follows acceptance and cannot round unfinished work to 100%', () => {
  assert.equal(operationProgress('DELIVERY', '10', '8', '3'), '30.00');
  assert.equal(operationProgress('PRODUCTION', '10', '8', '0'), '80.00');
  assert.equal(
    operationProgress(
      'PRODUCTION',
      '99999999999999.9999',
      '99999999999999.9998',
      '0',
    ),
    '99.99',
  );
  assert.equal(
    operationProgress(
      'PRODUCTION',
      '99999999999999.9999',
      '99999999999999.9999',
      '0',
    ),
    '100.00',
  );
});
