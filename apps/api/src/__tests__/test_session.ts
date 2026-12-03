import type { LightMyRequestResponse } from 'fastify';

/** The `Cookie` header that sends the session a response set. */
export function sessionCookie(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((c) => c.name === 'edu_session');
  if (!cookie) throw new Error(`No session cookie in a ${response.statusCode} response`);
  return `edu_session=${cookie.value}`;
}
