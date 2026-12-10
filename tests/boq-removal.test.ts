import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boqRemovalPayloadHash,
  boqRemovalRequestAuditId,
  validateBoqRemovalPayload,
} from '../lib/boq/removal-validation.ts';

const payload = {
  boqId: 'boq-1',
  itemId: 'item-1',
  expectedLatestVersion: 2,
  reason: 'Salah memasukkan material',
  confirm: 'yes' as const,
  requestId: 'ee227ba6-d072-4aa5-bfdb-598edbdd40a2',
};
test('BoQ removal requires one exact target, current revision, reason and explicit confirmation', () => {
  assert.equal(validateBoqRemovalPayload(payload).success, true);
  assert.equal(
    validateBoqRemovalPayload({
      materialId: 'material-1',
      expectedMaterialUpdatedAt: '2026-12-10T00:00:00.000Z',
      reason: payload.reason,
      confirm: 'yes',
      requestId: payload.requestId,
    }).success,
    true,
  );
  for (const patch of [
    { reason: '   ' },
    { reason: 'a'.repeat(1001) },
    { confirm: 'no' },
    { requestId: 'not-uuid' },
    { expectedLatestVersion: 0 },
    { expectedLatestVersion: 1.5 },
    { itemId: '' },
    { materialId: 'other-target' },
  ]) {
    assert.equal(
      validateBoqRemovalPayload({ ...payload, ...patch }).success,
      false,
    );
  }
});
test('BoQ removal retry is bound to actor, item, reason and expected state without depending on key order', () => {
  const hash = boqRemovalPayloadHash('actor-1', payload);
  assert.equal(
    boqRemovalPayloadHash('actor-1', {
      requestId: payload.requestId,
      confirm: payload.confirm,
      reason: payload.reason,
      expectedLatestVersion: 2,
      itemId: 'item-1',
      boqId: 'boq-1',
    }),
    hash,
  );
  assert.notEqual(boqRemovalPayloadHash('actor-2', payload), hash);
  for (const patch of [
    { itemId: 'item-2' },
    { reason: 'Alasan koreksi lainnya' },
    { expectedLatestVersion: 3 },
  ])
    assert.notEqual(
      boqRemovalPayloadHash('actor-1', { ...payload, ...patch }),
      hash,
    );
  assert.equal(
    boqRemovalRequestAuditId(payload.requestId),
    boqRemovalRequestAuditId(payload.requestId),
  );
});
