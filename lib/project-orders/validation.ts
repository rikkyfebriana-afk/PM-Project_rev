import { z } from 'zod';
import {
  projectOrderQuantityDecimal,
  projectOrderQuantityUnits,
} from './model.ts';

const text = (maximum: number) => z.string().trim().max(maximum).default('');
const normalized = (minimum: number, maximum: number) =>
  z.string().normalize('NFKC').trim().min(minimum).max(maximum);

export const projectOrderSchema = z
  .object({
    projectId: z.string().trim().min(1).max(128),
    projectUpdatedAt: z.iso.datetime({
      error: 'Versi proyek tidak valid. Muat ulang halaman.',
    }),
    id: text(128),
    updatedAt: text(40),
    code: normalized(1, 80).transform((value) => value.toUpperCase()),
    name: normalized(2, 200),
    quantity: z
      .string()
      .trim()
      .regex(
        /^\d{1,14}(?:\.\d{1,4})?$/,
        'Jumlah maksimal empat desimal, gunakan titik desimal.',
      )
      .refine(
        (value) =>
          /^\d{1,14}(?:\.\d{1,4})?$/.test(value) &&
          projectOrderQuantityUnits(value) > 0n,
        'Jumlah pesanan harus lebih dari nol.',
      )
      .transform((value) =>
        projectOrderQuantityDecimal(projectOrderQuantityUnits(value)),
      ),
    unit: normalized(1, 32).transform((value) => value.toUpperCase()),
    siteId: text(128),
  })
  .superRefine((value, context) => {
    if (value.id && !z.iso.datetime().safeParse(value.updatedAt).success)
      context.addIssue({
        code: 'custom',
        path: ['updatedAt'],
        message: 'Versi pesanan tidak valid. Muat ulang halaman.',
      });
  });

export type ProjectOrderInput = z.infer<typeof projectOrderSchema>;
