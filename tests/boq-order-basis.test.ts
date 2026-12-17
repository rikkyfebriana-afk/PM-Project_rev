import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeOrderBasis,
  readOrderAllocations,
  orderBasisIsStale,
} from '../lib/boq/order-basis.ts';
import { validateBoqImportPayload } from '../lib/boq/validation.ts';

const packages = [
  { id: 'ems', code: 'ORD-EMS', name: 'EMS', unit: 'UNIT', quantity: '5.0000' },
  {
    id: 'panel',
    code: 'ORD-PANEL',
    name: 'Panel',
    unit: 'SET',
    quantity: '2.0000',
  },
];
const allocations = [
  { packageId: 'ems', quantityPerUnit: '2' },
  { packageId: 'panel', quantityPerUnit: '3' },
];
const base = {
  projectId: 'p1',
  fileName: 'Manual',
  sheetName: 'Manual',
  rows: [
    {
      itemNo: '1',
      itemCode: 'MCB-32',
      itemType: 'MATERIAL',
      description: 'MCB 32 A',
      unit: 'PCS',
      quantity: '123',
      unitPrice: '10000.25',
      quantityBasis: 'PER_ORDER_UNIT',
      orderAllocations: allocations,
    },
  ],
};
test('one SKU aggregates contributions from several orders and ignores supplied totals and snapshots', () => {
  const result = normalizeOrderBasis(
    'PER_ORDER_UNIT',
    allocations.map((r) => ({
      ...r,
      orderQuantity: '999',
      packageName: 'FORGED',
    })),
    packages,
  );
  assert.equal(result.quantity, '16.0000');
  assert.equal(result.orderAllocations[0].packageName, 'EMS');
  assert.equal(result.orderAllocations[0].orderQuantity, '5.0000');
  const validated = validateBoqImportPayload(base, packages);
  assert.equal(validated.success, true);
  if (!validated.success) return;
  assert.equal(validated.data.rows[0].quantity, '16.0000');
  assert.equal(validated.data.totalValue, '160004.00');
  assert.equal(validated.data.rows.length, 1);
});
test('legacy and imported TOTAL quantities retain canonical hashes and never scale automatically', () => {
  const row = {
    ...base.rows[0],
    quantity: '7',
    quantityBasis: 'TOTAL',
    orderAllocations: undefined,
  };
  const a = validateBoqImportPayload({ ...base, rows: [row] }, packages),
    b = validateBoqImportPayload({
      ...base,
      rows: [{ ...row, quantityBasis: undefined }],
    });
  assert.ok(a.success && b.success);
  if (a.success && b.success) {
    assert.equal(a.data.sourceHash, b.data.sourceHash);
    assert.equal(a.data.rows[0].quantity, '7.0000');
    assert.equal(a.data.totalValue, '70001.75');
  }
  assert.throws(() => normalizeOrderBasis('TOTAL', allocations, packages));
});
test('order basis rejects foreign IDs, duplicates, missing allocations, precision loss and overflow', () => {
  for (const raw of [
    [],
    [{ packageId: 'foreign', quantityPerUnit: '1' }],
    [allocations[0], allocations[0]],
    [{ packageId: 'ems', quantityPerUnit: '-1' }],
    [{ packageId: 'ems', quantityPerUnit: '0' }],
  ])
    assert.throws(() => normalizeOrderBasis('PER_ORDER_UNIT', raw, packages));
  assert.throws(
    () =>
      normalizeOrderBasis(
        'PER_ORDER_UNIT',
        [{ packageId: 'x', quantityPerUnit: '0.0001' }],
        [{ ...packages[0], id: 'x', quantity: '0.0001' }],
      ),
    /4 desimal/,
  );
  assert.throws(
    () =>
      normalizeOrderBasis(
        'PER_ORDER_UNIT',
        [{ packageId: 'ems', quantityPerUnit: '99999999999999.9999' }],
        packages,
      ),
    /batas/,
  );
  const max = normalizeOrderBasis(
    'PER_ORDER_UNIT',
    [{ packageId: 'ems', quantityPerUnit: '1' }],
    [{ ...packages[0], quantity: '99999999999999.9999' }],
  );
  assert.equal(max.quantity, '99999999999999.9999');
});
test('stale checks track quantity/unit changes, preserve snapshots and ignore cosmetic renaming', () => {
  const basis = normalizeOrderBasis('PER_ORDER_UNIT', allocations, packages);
  assert.equal(
    orderBasisIsStale(basis.quantityBasis, basis.orderAllocations, packages),
    false,
  );
  assert.equal(
    orderBasisIsStale(
      basis.quantityBasis,
      basis.orderAllocations,
      packages.map((p) => ({ ...p, name: 'Renamed' })),
    ),
    false,
  );
  assert.equal(
    orderBasisIsStale(basis.quantityBasis, basis.orderAllocations, [
      { ...packages[0], quantity: '6' },
      packages[1],
    ]),
    true,
  );
  assert.equal(
    orderBasisIsStale(basis.quantityBasis, basis.orderAllocations, [
      { ...packages[0], unit: 'PCS' },
      packages[1],
    ]),
    true,
  );
  assert.equal(
    orderBasisIsStale(basis.quantityBasis, basis.orderAllocations, []),
    true,
  );
  assert.deepEqual(
    readOrderAllocations(basis.orderAllocations),
    basis.orderAllocations,
  );
  const changed = validateBoqImportPayload(base, [
      { ...packages[0], quantity: '6' },
      packages[1],
    ]),
    original = validateBoqImportPayload(base, packages);
  assert.ok(changed.success && original.success);
  if (changed.success && original.success)
    assert.notEqual(changed.data.sourceHash, original.data.sourceHash);
});
