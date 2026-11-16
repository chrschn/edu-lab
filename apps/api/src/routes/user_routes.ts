import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { users } from '../db/schema.js';
import type { RouteContext } from './route_context.js';

/** Registration and login (`/api/users`). */
export function registerUserRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post('/api/users/register', async (request, reply) => {
    const schema = z.object({
      account: z.string().min(1),
      password: z.string().min(4),
      email: z.string().email().optional(),
      userName: z.string().default(''),
    });
    const body = schema.parse(request.body);
    const existing = await ctx.db.select().from(users).where(eq(users.account, body.account));
    if (existing.length > 0) {
      return reply.status(409).send({ rc: 'error', message: 'Account already exists' });
    }
    const [created] = await ctx.db
      .insert(users)
      .values({
        account: body.account,
        passwordHash: hashPassword(body.password),
        hashAlgorithm: 'scrypt',
        email: body.email ?? null,
        userName: body.userName,
        // Clients can't choose their role; only students register themselves.
        role: 'STUDENT',
        isActivated: true,
      })
      .returning();

    return {
      rc: 'ok',
      user: {
        id: created.id,
        account: created.account,
        email: created.email,
        userName: created.userName,
        role: created.role,
      },
    };
  });

  app.post('/api/users/login', async (request, reply) => {
    const schema = z.object({
      account: z.string().min(1),
      password: z.string().min(1),
    });
    const body = schema.parse(request.body);
    const [user] = await ctx.db.select().from(users).where(eq(users.account, body.account));
    if (!user) {
      return reply.status(401).send({ rc: 'error', message: 'Invalid credentials' });
    }

    const verification = verifyPassword(body.password, user.passwordHash, user.legacySaltHex);
    if (!verification.valid) {
      return reply.status(401).send({ rc: 'error', message: 'Invalid credentials' });
    }

    // Transparently upgrade migrated `scrypt-over-sha1` accounts to direct `scrypt`
    const rehash = verification.needsRehashUpgrade
      ? { passwordHash: hashPassword(body.password), legacySaltHex: null, hashAlgorithm: 'scrypt' }
      : {};
    await ctx.db
      .update(users)
      .set({ ...rehash, lastLoginAt: new Date() })
      .where(eq(users.id, user.id));

    return {
      rc: 'ok',
      user: {
        id: user.id,
        account: user.account,
        email: user.email,
        userName: user.userName,
        role: user.role,
      },
    };
  });
}
