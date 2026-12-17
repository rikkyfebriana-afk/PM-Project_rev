import test from 'node:test';
import assert from 'node:assert/strict';
import { projectOrderSchema } from '../lib/project-orders/validation.ts';
import {
  formatOrderQuantity,
  projectOrderProgress,
} from '../lib/project-orders/model.ts';

const input = {
  projectId: 'p1',
  projectUpdatedAt: '2026-12-17T01:00:00.000Z',
  id: '',
  updatedAt: '',
  code: ' ord-001 ',
  name: ' EMS Monitoring ',
  quantity: '5',
  unit: ' unit ',
  siteId: '',
};
test('project orders normalize identity and preserve exact quantity and version requirements', () => {
  const row = projectOrderSchema.parse(input);
  assert.equal(row.code, 'ORD-001');
  assert.equal(row.name, 'EMS Monitoring');
  assert.equal(row.quantity, '5.0000');
  assert.equal(row.unit, 'UNIT');
  assert.equal(
    projectOrderSchema.safeParse({ ...input, id: 'order', updatedAt: '' })
      .success,
    false,
  );
  assert.equal(
    projectOrderSchema.safeParse({ ...input, projectUpdatedAt: 'bad' }).success,
    false,
  );
  for (const quantity of [
    '0',
    '-1',
    '1.00001',
    '1e4',
    'abc',
    '999999999999999',
  ])
    assert.equal(
      projectOrderSchema.safeParse({ ...input, quantity }).success,
      false,
      quantity,
    );
  assert.equal(
    formatOrderQuantity('99999999999999.9999'),
    '99.999.999.999.999,9999',
  );
  assert.equal(formatOrderQuantity('5.0000'), '5');
});
test('order completion requires realized quantity through every required phase and accepted Delivery', () => {
  const rows = [
    { phase: 'PRODUCTION', targetQty: '5', actualQty: '5', acceptedQty: null },
    { phase: 'DELIVERY', targetQty: '5', actualQty: '5', acceptedQty: '3.25' },
    {
      phase: 'INSTALLATION',
      targetQty: '5',
      actualQty: '4',
      acceptedQty: null,
    },
  ];
  assert.deepEqual(
    projectOrderProgress('5', ['PRODUCTION', 'DELIVERY', 'INSTALLATION'], rows),
    { completedQty: '3.2500', remainingQty: '1.7500' },
  );
  assert.deepEqual(
    projectOrderProgress(
      '5',
      ['PRODUCTION', 'DELIVERY', 'INSTALLATION', 'BAST'],
      rows,
    ),
    { completedQty: '0.0000', remainingQty: '5.0000' },
  );
  assert.deepEqual(projectOrderProgress('5', ['PRODUCTION'], []), {
    completedQty: null,
    remainingQty: null,
  });
});
test('partial batch realizations sum exactly without combining different phases', () => {
  const rows = [
    {
      phase: 'PRODUCTION',
      targetQty: '0.1',
      actualQty: '0.1',
      acceptedQty: null,
    },
    {
      phase: 'PRODUCTION',
      targetQty: '0.2',
      actualQty: '0.2',
      acceptedQty: null,
    },
  ];
  assert.deepEqual(projectOrderProgress('0.3', ['PRODUCTION'], rows), {
    completedQty: '0.3000',
    remainingQty: '0.0000',
  });
});
