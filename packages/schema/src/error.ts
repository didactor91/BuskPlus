/**
 * Error contracts (TDD §6): application errors carry a stable machine `code`
 * and are transported as `application/problem+json` documents (RFC 9457).
 * Unknown members are RFC 9457 extension members and are preserved.
 */
import { z } from 'zod';

export const appErrorCodeSchema = z.string().min(1);
export type AppErrorCode = z.infer<typeof appErrorCodeSchema>;

export const problemSchema = z.looseObject({
  type: z.string().min(1).default('about:blank'),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  detail: z.string().min(1).optional(),
  instance: z.string().min(1).optional(),
});
export type Problem = z.infer<typeof problemSchema>;

export const appErrorSchema = problemSchema.extend({ code: appErrorCodeSchema });
export type AppError = z.infer<typeof appErrorSchema>;
