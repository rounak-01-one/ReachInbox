export interface FieldIssue {
  path: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: FieldIssue[] = [],
  ) {
    super(code);
  }
}

/** Typed fetch for the same-origin API (the Vite proxy in dev). Cookies ride along; errors become ApiError. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const { json, idempotencyKey, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...rest,
      headers: {
        ...(json !== undefined && { 'Content-Type': 'application/json' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
        ...headers,
      },
      ...(json !== undefined && { body: JSON.stringify(json) }),
    });
  } catch {
    throw new ApiError(0, 'network_error');
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; details?: FieldIssue[] };
    throw new ApiError(res.status, b.error ?? 'unknown_error', b.details ?? []);
  }
  return body as T;
}

/** Plain-language text for an error; raw codes are never shown to the user. */
export function describeError(err: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.status === 0) return 'Can’t reach the server. Check your connection and try again.';
  if (err.status === 401) return 'Your session ended. Sign in again.';
  if (err.status === 503) {
    return err.code === 'search_unavailable'
      ? 'Search is temporarily unavailable. Your emails are not affected.'
      : 'The service is busy. Try again in a moment.';
  }
  return fallback;
}
