/** Typed requests to the API, checked against the protocol's schemas. */
import type { AccountErrorCode } from '@edulab/protocol';
import { AccountErrorResponseSchema } from '@edulab/protocol';
import type { z } from 'zod';
import { useLabStore } from '../store/use_lab_store.js';

/** A request the server refused, or one that didn't reach it. */
export class ApiError extends Error {
  constructor(
    /** The HTTP status, or 0 if the server wasn't reached. */
    readonly status: number,
    readonly code: AccountErrorCode | 'network' | 'server_error',
    /** For 429: the seconds the server asks to wait. */
    readonly retryAfter?: number,
  ) {
    super(`${status} ${code}`);
    this.name = 'ApiError';
  }
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Sends a request and returns its reply as `schema` describes it, or throws an {@link ApiError}. */
export async function apiRequest<S extends z.ZodType>(
  schema: S,
  method: HttpMethod,
  path: string,
  body?: unknown,
  options: { keepalive?: boolean } = {},
): Promise<z.infer<S>> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      keepalive: options.keepalive,
      headers: {
        // Mails go out in the language of the lab, not of the browser.
        'Accept-Language': useLabStore.getState().locale,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const json: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = AccountErrorResponseSchema.safeParse(json);
    const retryHeader = Number(response.headers.get('Retry-After'));
    throw new ApiError(
      response.status,
      error.success ? error.data.code : response.status >= 500 ? 'server_error' : 'invalid_request',
      error.success && error.data.retryAfter !== undefined
        ? error.data.retryAfter
        : Number.isFinite(retryHeader) && retryHeader > 0
          ? retryHeader
          : undefined,
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiError(response.status, 'server_error');
  return parsed.data;
}

/** The message key that explains an API error to the user. */
export function apiErrorKey(error: unknown): string {
  if (!(error instanceof ApiError)) return 'ACCOUNT_ERROR_network';
  return `ACCOUNT_ERROR_${error.code}`;
}
