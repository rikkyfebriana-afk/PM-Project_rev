import { z } from 'zod';
import { dateOnlyInTimeZone } from '../../business-date.ts';

export function boardCurrentYear(now = new Date()) {
  return dateOnlyInTimeZone(
    now,
    process.env.APP_TIME_ZONE || 'Asia/Jakarta',
  ).getUTCFullYear();
}
export const boardFilterSchema = z.object({
  year: z.coerce
    .number()
    .int()
    .min(2000)
    .max(2100)
    .default(() => boardCurrentYear()),
  projectId: z.string().trim().max(128).default(''),
});
export const boardExportSchema = boardFilterSchema.extend({
  format: z.enum(['pdf', 'pptx', 'xlsx']),
});
