import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Role } from '../../common/auth/role.enum';
import type { SessionTransport } from './entities/access-session.entity';
export type SessionAccount = {
  id: string;
  username: string;
  email: string;
  role: Role;
  enabled: boolean;
  createdAt: Date;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
@Injectable()
export class AccessSessionService {
  constructor(@InjectDataSource() private readonly database: DataSource) {}
  private identity(userId: string): void {
    if (
      typeof userId !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(userId) ||
      BigInt(userId) > 9223372036854775807n
    )
      throw new UnauthorizedException('Invalid token');
  }
  async create(
    userId: string,
    transport: SessionTransport,
    issue: (
      user: SessionAccount,
      sessionId: string,
    ) => Promise<{ token: string; expiresAt: number }>,
  ) {
    this.identity(userId);
    return this.database.transaction('READ COMMITTED', async (manager) => {
      // Account first, then sessions: shared ordering with logout-all and disable.
      const [user] = await manager.query(
        `SELECT id::text AS id, username, email, role, enabled,
        created_at AS "createdAt" FROM app_user WHERE id = $1::bigint FOR UPDATE`,
        [userId],
      );
      if (!user?.enabled)
        throw new UnauthorizedException('Invalid credentials');
      const sessionId = randomUUID();
      const result = await issue(user, sessionId);
      const now = Math.floor(Date.now() / 1000);
      if (
        !Number.isSafeInteger(result.expiresAt) ||
        result.expiresAt <= now ||
        result.expiresAt - now > 900
      )
        throw new Error('Invalid session expiration');
      await manager.query(
        `INSERT INTO auth_session(id,user_id,transport,expires_at)
        VALUES($1::uuid,$2::bigint,$3,to_timestamp($4))`,
        [sessionId, userId, transport, result.expiresAt],
      );
      return { ...result, sessionId, user };
    });
  }
  async assertActive(
    id: string,
    userId: string,
    transport: SessionTransport,
    expiresAt: number,
  ): Promise<void> {
    this.identity(userId);
    if (typeof id !== 'string' || !uuid.test(id))
      throw new UnauthorizedException('Invalid token');
    const [session] = await this.database.query(
      `SELECT 1 FROM auth_session
      WHERE id=$1::uuid AND user_id=$2::bigint AND transport=$3
      AND revoked_at IS NULL AND expires_at > clock_timestamp()
      AND expires_at=to_timestamp($4)`,
      [id, userId, transport, expiresAt],
    );
    if (!session) throw new UnauthorizedException('Invalid token');
  }
  async revokeCurrent(
    id: string,
    userId: string,
    transport: SessionTransport,
  ): Promise<void> {
    this.identity(userId);
    if (typeof id !== 'string' || !uuid.test(id))
      throw new UnauthorizedException('Invalid token');
    await this.database.query(
      `UPDATE auth_session SET revoked_at=clock_timestamp()
      WHERE id=$1::uuid AND user_id=$2::bigint AND transport=$3 AND revoked_at IS NULL`,
      [id, userId, transport],
    );
  }
  async revokeAll(userId: string): Promise<void> {
    this.identity(userId);
    await this.database.transaction('READ COMMITTED', async (manager) => {
      await manager.query(
        'SELECT id::text FROM app_user WHERE id=$1::bigint FOR UPDATE',
        [userId],
      );
      await this.revokeAllWithin(manager, userId);
    });
  }
  async revokeAllWithin(manager: EntityManager, userId: string): Promise<void> {
    this.identity(userId);
    // Caller already holds account row lock. No additional account/advisory lock here.
    await manager.query(
      `UPDATE auth_session SET revoked_at=clock_timestamp()
      WHERE user_id=$1::bigint AND revoked_at IS NULL`,
      [userId],
    );
  }
}
