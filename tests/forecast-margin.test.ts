import test from 'node:test';
import assert from 'node:assert/strict';
import {
  projectForecastMargin,
  summarizeForecast,
  type ForecastSource,
} from '../lib/finance/forecast.ts';

const project = (changes: Partial<ForecastSource> = {}): ForecastSource => ({
  poValue: '100.00',
  forecastCost: '0.00',
  customerPoNumber: 'PO-1',
  customerPoStatus: 'RECEIVED',
  ...changes,
});

test('missing forecasts stay unknown instead of showing a 100 percent margin', () => {
  assert.deepEqual(summarizeForecast([project()]), {
    margin: null,
    eligibleCount: 1,
    coveredCount: 0,
    eligiblePo: '100.00',
    coveredPo: '0.00',
    coveredForecast: '0.00',
  });
  assert.equal(projectForecastMargin(project()), null);
  assert.equal(summarizeForecast([]).margin, null);
  assert.equal(summarizeForecast([]).eligibleCount, 0);
});

test('portfolio margin uses matching covered revenue and reports partial forecast coverage', () => {
  assert.deepEqual(
    summarizeForecast([
      project({ forecastCost: '30' }),
      project({ poValue: '900' }),
    ]),
    {
      margin: 70,
      eligibleCount: 2,
      coveredCount: 1,
      eligiblePo: '1000.00',
      coveredPo: '100.00',
      coveredForecast: '30.00',
    },
  );
});

test('forecast coverage excludes draft/cancelled/unnamed POs', () => {
  const excluded: Partial<ForecastSource>[] = [
    { customerPoStatus: 'DRAFT' },
    { customerPoStatus: 'CANCELLED' },
    { customerPoStatus: 'UNKNOWN' },
    { customerPoNumber: null },
    { customerPoNumber: ' ' },
  ];
  for (const fields of excluded) {
    const p = project({ forecastCost: '50', ...fields });
    assert.equal(projectForecastMargin(p), null);
    assert.equal(summarizeForecast([p]).eligibleCount, 0);
  }
  const summary = summarizeForecast(
    ['RECEIVED', 'IN_PROGRESS', 'COMPLETED'].map((customerPoStatus) =>
      project({
        customerPoStatus,
        forecastCost: '75',
        customerPoNumber: ' PO-1 ',
      }),
    ),
  );
  assert.equal(summary.margin, 25);
  assert.equal(summary.coveredCount, 3);
  assert.equal(summary.eligibleCount, 3);
});

test('zero-value confirmed POs retain forecast coverage while an empty denominator has no margin', () => {
  const zeroPo = project({ poValue: '0', forecastCost: '50' });
  assert.equal(projectForecastMargin(zeroPo), null);
  const zero = summarizeForecast([zeroPo]);
  assert.equal(zero.eligibleCount, 1);
  assert.equal(zero.coveredCount, 1);
  assert.equal(zero.coveredPo, '0.00');
  assert.equal(zero.coveredForecast, '50.00');
  const mixed = summarizeForecast([project({ forecastCost: '50' }), zeroPo]);
  assert.equal(mixed.margin, 0);
  assert.equal(mixed.eligibleCount, 2);
  assert.equal(mixed.coveredCount, 2);
  assert.equal(mixed.coveredForecast, '100.00');
});

test('forecast sums retain large exact cents and GM supports negative results', () => {
  const summary = summarizeForecast([
    project({
      poValue: '9999999999999999.99',
      forecastCost: '4999999999999999.99',
    }),
    project({ poValue: '0.01', forecastCost: '0.01' }),
  ]);
  assert.equal(summary.coveredPo, '10000000000000000.00');
  assert.equal(summary.coveredForecast, '5000000000000000.00');
  assert.equal(summary.margin, 50);
  assert.equal(projectForecastMargin(project({ forecastCost: '125' })), -25);
  assert.equal(
    projectForecastMargin(project({ poValue: '3', forecastCost: '1' })),
    66.66,
  );
  assert.equal(projectForecastMargin(project({ forecastCost: '-0.01' })), null);
});
