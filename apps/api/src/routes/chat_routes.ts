import { getPlatformManifest } from '@edulab/platforms';
import type { ChatResponse } from '@edulab/protocol';
import { ChatDebugFeedbackSchema, ChatFeedbackSchema, ChatRequestSchema } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import { sendError } from '../auth/session.js';
import type { Throttle, WindowLimit } from '../auth/throttle.js';
import type { ChatService } from '../chat/chat_service.js';

/** The largest chat request: the program and the history. */
const CHAT_BODY_LIMIT = 512 * 1024;
/** Pre-parse HTTP backstop sized for school NATs so malformed bursts cannot spin Zod parsing. */
const CHAT_HTTP_IP_LIMIT: WindowLimit = { perMinute: 240, perHour: 2400 };
const CHAT_FEEDBACK_IP_LIMIT: WindowLimit = { perMinute: 12, perHour: 120 };

const DISABLED: ChatResponse = { kind: 'error', code: 'disabled' };
const LOGIN_REQUIRED: ChatResponse = { kind: 'error', code: 'login_required' };

/** The chat buddy (`/api/chat`); without a service, the chat is disabled. */
export function registerChatRoutes(
  app: FastifyInstance,
  chat: ChatService | undefined,
  throttle?: Throttle,
): void {
  app.post('/api/chat', { bodyLimit: CHAT_BODY_LIMIT }, async (request, reply) => {
    if (!chat) return DISABLED;
    if (chat.access === 'login' && !request.user) return LOGIN_REQUIRED;
    if (throttle) {
      const wait = throttle.check([
        [`chat_http:${throttle.ipKey(request.ip)}`, CHAT_HTTP_IP_LIMIT],
      ]);
      if (wait > 0) {
        return { kind: 'rate_limited', retryAfterSeconds: wait } satisfies ChatResponse;
      }
    }
    const parsed = ChatRequestSchema.safeParse(request.body);
    if (!parsed.success || !getPlatformManifest(parsed.data.configuration.robot)) {
      return reply.status(400).send({ rc: 'error', message: 'Invalid chat request' });
    }
    if (chat.debug && parsed.data.debugConsent !== true) {
      return reply.status(400).send({ rc: 'error', message: 'Chat debug consent is required' });
    }
    return chat.answer(
      parsed.data,
      request.ip,
      request.user?.kind ?? null,
      request.user?.sessionHash,
    );
  });

  app.post('/api/chat/feedback', async (request, reply) => {
    if (!chat) return reply.status(404).send();
    if (throttle) {
      const wait = throttle.check([
        [`chat_fb:${throttle.ipKey(request.ip)}`, CHAT_FEEDBACK_IP_LIMIT],
      ]);
      if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    }
    await chat.rate(ChatFeedbackSchema.parse(request.body));
    return reply.status(204).send();
  });

  // Test/dev only: a rating with its reason, stored with the exchange; `chat:feedback` reads them.
  if (!chat?.debug) return;
  app.post('/api/chat/debug/feedback', async (request, reply) => {
    if (throttle) {
      const wait = throttle.check([
        [`chat_fb:${throttle.ipKey(request.ip)}`, CHAT_FEEDBACK_IP_LIMIT],
      ]);
      if (wait > 0) return sendError(reply, 429, 'too_many_requests', wait);
    }
    const parsed = ChatDebugFeedbackSchema.safeParse(request.body);
    if (!parsed.success)
      return reply.status(400).send({ rc: 'error', message: 'Invalid feedback' });
    const found = await chat.rateExchange(parsed.data);
    return reply.status(found ? 204 : 404).send();
  });
}
