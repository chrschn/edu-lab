import { getPlatformManifest } from '@edulab/platforms';
import type { ChatResponse } from '@edulab/protocol';
import { ChatFeedbackSchema, ChatRequestSchema } from '@edulab/protocol';
import type { FastifyInstance } from 'fastify';
import type { ChatService } from '../chat/chat_service.js';

/** The largest chat request: the program and the history. */
const CHAT_BODY_LIMIT = 512 * 1024;

const DISABLED: ChatResponse = { kind: 'error', code: 'disabled' };

/** The chat buddy (`/api/chat`); without a service, the chat is disabled. */
export function registerChatRoutes(app: FastifyInstance, chat: ChatService | undefined): void {
  app.post('/api/chat', { bodyLimit: CHAT_BODY_LIMIT }, async (request, reply) => {
    if (!chat) return DISABLED;
    const parsed = ChatRequestSchema.safeParse(request.body);
    if (!parsed.success || !getPlatformManifest(parsed.data.configuration.robot)) {
      return reply.status(400).send({ rc: 'error', message: 'Invalid chat request' });
    }
    return chat.answer(parsed.data, request.ip);
  });

  app.post('/api/chat/feedback', async (request, reply) => {
    if (!chat) return reply.status(404).send();
    await chat.rate(ChatFeedbackSchema.parse(request.body));
    return reply.status(204).send();
  });
}
