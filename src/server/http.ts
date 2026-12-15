import { z } from 'zod';
import { newPasswordProblem } from '../shared/password.ts';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const label = issue.path.join('.');
  throw new HttpError(400, label ? `${label} – ${issue.message}` : issue.message);
}

export const id = z.uuid();
export const text = (label: string, max: number) => z.string().trim().min(1, `${label} is required.`).max(max);
export const email = z.string().trim().max(254).toLowerCase().pipe(z.email('Enter a valid email address.'));
export const password = z.string().superRefine((value, context) => {
  const problem = newPasswordProblem(value);
  if (problem) context.addIssue({ code: 'custom', message: problem });
});
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is invalid.');
export const role = z.enum(['ADMIN', 'MANAGER', 'STAFF']);
export const access = z.object({ role, warehouseIds: z.array(id).max(100).default([]) });
