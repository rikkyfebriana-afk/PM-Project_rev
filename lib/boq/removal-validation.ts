import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { BoqRemovalPayload } from './types.ts';

const identifier = z.string().trim().min(1).max(128);
const common = {
  reason: z.string().trim().min(5).max(1000),
  confirm: z.literal('yes'),
  requestId: z.uuid(),
};
const removalSchema = z.union([
  z.strictObject({
    ...common,
    boqId: identifier,
    itemId: identifier,
    expectedLatestVersion: z.number().int().min(1).max(2147483646),
  }),
  z.strictObject({
    ...common,
    materialId: identifier,
    expectedMaterialUpdatedAt: z.iso.datetime(),
  }),
]);

export function validateBoqRemovalPayload(input: unknown) {
  return removalSchema.safeParse(input);
}

export function normalizedRemovalCode(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleUpperCase('en-US');
}

export function boqRemovalPayloadHash(
  actorId: string,
  input: BoqRemovalPayload,
) {
  // Explicit ordering keeps the hash stable even when a client orders keys differently.
  const target =
    'boqId' in input
      ? {
          boqId: input.boqId,
          itemId: input.itemId,
          expectedLatestVersion: input.expectedLatestVersion,
        }
      : {
          materialId: input.materialId,
          expectedMaterialUpdatedAt: input.expectedMaterialUpdatedAt,
        };
  return createHash('sha256')
    .update(
      JSON.stringify({
        operation: 'BOQ_ITEM_REMOVAL_V1',
        actorId,
        requestId: input.requestId,
        reason: input.reason,
        confirm: input.confirm,
        target,
      }),
    )
    .digest('hex');
}

export function boqRemovalRequestAuditId(requestId: string) {
  // AuditLog.id is already unique, so request replay needs no schema change.
  return `boq-removal-${createHash('sha256').update(requestId).digest('hex')}`;
}
