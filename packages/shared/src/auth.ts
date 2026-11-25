import { z } from 'zod';

export const meResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/** Whitelisted `?error=` codes on the login redirect; never provider-supplied text. */
export const loginErrorCodes = [
  'access_denied',
  'invalid_state',
  'email_unverified',
  'idp_unavailable',
  'login_failed',
] as const;
export type LoginErrorCode = (typeof loginErrorCodes)[number];
