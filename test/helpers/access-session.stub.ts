import { UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
/** Explicit storage double for pre-existing HTTP tests of non-storage concerns.
 * Real registry enforcement is covered by isolated PostgreSQL tests. */
export function sessionStub(users: any) {
  const revoked = new Set<string>();
  const revokedUsers = new Set<string>();
  return {
    assertActive: jest.fn(async (id: string, userId: string) => {
      if (revoked.has(id) || revokedUsers.has(userId))
        throw new UnauthorizedException('Invalid token');
    }),
    revokeCurrent: jest.fn(async (id: string) => {
      revoked.add(id);
    }),
    revokeAll: jest.fn(async (id: string) => {
      revokedUsers.add(id);
    }),
    revokeAllWithin: jest.fn().mockResolvedValue(undefined),
    create: async (id: string, _transport: string, issue: any) => {
      const result =
        users.findByEmailWithPassword?.mock?.results?.at(-1)?.value;
      const user = result ? await result : await users.findById(id);
      const sessionId = randomUUID();
      return { ...(await issue(user, sessionId)), sessionId, user };
    },
  };
}
