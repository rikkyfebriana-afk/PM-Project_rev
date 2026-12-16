import { z } from 'zod';

export const customerReportFilterSchema = z.object({
  customer: z.string().trim().max(250).default(''),
  projectId: z.string().trim().max(128).default(''),
});
export const customerReportExportSchema = customerReportFilterSchema.extend({
  customer: z.string().trim().min(1).max(250),
  format: z.enum(['pdf', 'pptx', 'xlsx']),
});
