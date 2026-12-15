import test from 'node:test';
import assert from 'node:assert/strict';
import {
  financePoGroup,
  summarizeFinancePo,
  summarizeClosedCustomerPo,
  exactPoMoney,
} from '../lib/finance/po-summary.ts';
test('finance groups exclusively by customer PO status, not project lifecycle', () => {
  const rows = [
    'RECEIVED',
    'IN_PROGRESS',
    'COMPLETED',
    'DRAFT',
    'CANCELLED',
  ].map((customerPoStatus, i) => ({
    customerPoStatus,
    customerPoNumber: `PO-${i}`,
    poValue: '10.10',
    status: 'CLOSED',
  }));
  const result = summarizeFinancePo(rows);
  for (const group of result.slice(0, 5)) {
    assert.equal(group.count, 1);
    assert.equal(group.value, '10.10');
  }
  assert.equal(
    result.reduce((n, g) => n + g.count, 0),
    5,
  );
});
test('unrecorded and unknown PO statuses do not inflate Open totals', () => {
  assert.equal(
    financePoGroup({ poValue: '1', customerPoStatus: 'RECEIVED' }),
    'UNRECORDED',
  );
  assert.equal(
    financePoGroup({
      poValue: '1',
      customerPoNumber: 'PO',
      customerPoStatus: 'UNKNOWN',
    }),
    'UNRECORDED',
  );
  assert.equal(
    summarizeFinancePo([]).every((g) => g.value === '0.00' && g.count === 0),
    true,
  );
});
test('PO totals retain precision and cents beyond JavaScript safe integer range', () => {
  const p = {
    customerPoNumber: 'PO',
    customerPoStatus: 'COMPLETED',
    poValue: '9999999999999999.99',
  };
  assert.equal(
    summarizeFinancePo([p, { ...p, poValue: '0.01' }])[2].value,
    '10000000000000000.00',
  );
  assert.equal(exactPoMoney('1234567.50'), 'Rp 1.234.567,50');
});

test('closed customer PO totals follow PO completion rather than project closure', () => {
  const rows = [
    {
      customerPoNumber: 'PO-COMPLETED-ACTIVE',
      customerPoStatus: 'COMPLETED',
      projectStatus: 'ACTIVE',
      poValue: '10.10',
      customerPoTax: '1.11',
    },
    {
      customerPoNumber: 'PO-COMPLETED-CLOSED',
      customerPoStatus: 'COMPLETED',
      projectStatus: 'CLOSED',
      poValue: '20.20',
      customerPoTax: '2.22',
    },
    {
      customerPoNumber: 'PO-IN-PROGRESS-CLOSED',
      customerPoStatus: 'IN_PROGRESS',
      projectStatus: 'CLOSED',
      poValue: '900.00',
      customerPoTax: '99.00',
    },
  ];
  assert.deepEqual(summarizeClosedCustomerPo(rows), {
    closedValue: '30.30',
    closedTax: '3.33',
    closedCount: 2,
  });
});

test('closed customer PO totals exclude absent numbers and all non-completed PO states', () => {
  const base = {
    customerPoNumber: 'PO-EXCLUDED',
    customerPoStatus: 'COMPLETED',
    poValue: '100.00',
    customerPoTax: '11.00',
  };
  const rows = [
    ...[undefined, null, '', ' \t '].map((customerPoNumber) => ({
      ...base,
      customerPoNumber,
    })),
    ...['DRAFT', 'CANCELLED', 'RECEIVED', 'IN_PROGRESS', 'UNKNOWN'].map(
      (customerPoStatus) => ({ ...base, customerPoStatus }),
    ),
    {
      ...base,
      customerPoNumber: '  PO-COUNTED  ',
      poValue: '25.50',
      customerPoTax: '2.50',
    },
  ];
  assert.deepEqual(summarizeClosedCustomerPo(rows), {
    closedValue: '25.50',
    closedTax: '2.50',
    closedCount: 1,
  });
});

test('closed PO base values and stored PPN retain exact cents at large totals', () => {
  const base = {
    customerPoNumber: 'PO-LARGE',
    customerPoStatus: 'COMPLETED',
  };
  const result = summarizeClosedCustomerPo([
    {
      ...base,
      poValue: '9999999999999999.99',
      customerPoTax: '1111111111111111.11',
    },
    {
      ...base,
      customerPoNumber: 'PO-SMALL',
      poValue: '0.02',
      customerPoTax: '0.01',
    },
  ]);
  assert.deepEqual(result, {
    closedValue: '10000000000000000.01',
    closedTax: '1111111111111111.12',
    closedCount: 2,
  });
  assert.equal(
    exactPoMoney(result.closedValue),
    'Rp 10.000.000.000.000.000,01',
  );
  assert.equal(exactPoMoney(result.closedTax), 'Rp 1.111.111.111.111.111,12');
});

test('closed customer PO totals have explicit zero values for an empty scope', () => {
  assert.deepEqual(summarizeClosedCustomerPo([]), {
    closedValue: '0.00',
    closedTax: '0.00',
    closedCount: 0,
  });
});
