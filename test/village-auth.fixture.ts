import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import * as argon2 from 'argon2';
import request from 'supertest';
import { DataSource } from 'typeorm';

export async function loginVillageTestUsers(app: INestApplication) {
  const db = app.get(DataSource);
  const suffix = randomBytes(8).toString('hex');
  const password = randomBytes(32).toString('hex');
  const hash = await argon2.hash(password);
  const ids: string[] = [];
  const bearer = { ADMIN: '', EDITOR: '', VIEWER: '' };
  const cleanup = async () => {
    await db.transaction(async manager => {
      await manager.query('DELETE FROM auth_session WHERE user_id = ANY($1::bigint[])', [ids]);
      await manager.query('DELETE FROM audit_log WHERE user_id = ANY($1::bigint[])', [ids]);
      await manager.query('DELETE FROM app_user WHERE id = ANY($1::bigint[])', [ids]);
    });
  };
  try {
    for (const role of ['ADMIN', 'EDITOR', 'VIEWER'] as const) {
      const username = `village-${role.toLowerCase()}-${suffix}`;
      const email = `${username}@example.test`;
      const [user] = await db.query(
        'INSERT INTO app_user (username, email, password_hash, role, enabled) VALUES ($1,$2,$3,$4,true) RETURNING id',
        [username, email, hash, role],
      );
      ids.push(String(user.id));
      const { body } = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .send({ email, password }).expect(200);
      expect(body.user.role).toBe(role);
      expect(typeof body.access_token).toBe('string');
      bearer[role] = 'Bearer ' + body.access_token;
    }
    return { bearer, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
