import { AddAuditRequestIdIndex1700000000003 } from '../../src/database/migrations/1700000000003-AddAuditRequestIdIndex';
import { CreateAccessSessions1700000000002 } from '../../src/database/migrations/1700000000002-CreateAccessSessions';
import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { AuditReaderService } from '../../src/audit/audit-reader.service';
import { AuditQueryDto } from '../../src/audit/dto/audit-query.dto';
import { parseAuditTimestamp } from '../../src/audit/dto/audit-timestamp';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { types as pgTypes } from 'pg';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module';
import { AccessTokenService } from '../../src/auth/access-token.service';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../../src/common/middleware/request-id.middleware';
import { requestContext } from '../../src/common/context/request-context';
import { VerificationController } from '../../src/verification/verification.controller';
import { DataSource, EntityManager } from 'typeorm';
import { realpathSync } from 'node:fs';
import {
  AuditService,
  type CreateAuditLogInput,
} from '../../src/audit/audit.service';
import {
  AuditAction,
  AuditLog,
} from '../../src/audit/entities/audit-log.entity';
import { Role } from '../../src/common/auth/role.enum';
import { DataStatus } from '../../src/common/verification/data-status.enum';
import { CreateTables1700000000000 } from '../../src/database/migrations/1700000000000-CreateTables';
import { SeedGovernorates1700000000001 } from '../../src/database/migrations/1700000000001-SeedGovernorates';
import { AppUser } from '../../src/users/entities/app-user.entity';
import {
  UsersService,
  LAST_ACTIVE_ADMIN_LOCK_KEY,
} from '../../src/users/users.service';
import { ListUsersQueryDto } from '../../src/users/dto/list-users-query.dto';
import { plainToInstance } from 'class-transformer';
import { DUMMY_PASSWORD_HASH } from '../../src/auth/dummy-password-hash';
import { VerificationService } from '../../src/verification/verification.service';
import { VillageName } from '../../src/village/entities/names/village-name.entity';
import { NameOrigin } from '../../src/village/entities/name-origins/name-origin.entity';

describe('Real PostgreSQL audit transaction atomicity', () => {
  let database: DataSource;
  let serial = 0;
  let httpApp: INestApplication | undefined;
  const audit = new AuditService();
  let fixture: { actor: string; target: string; name: string; origin: string };

  beforeAll(async () => {
    const env = process.env;
    if (
      env.QARYATI_ISOLATED_ROLLBACK !== 'true' ||
      env.QARYATI_TEST_DB_HOST !== '127.0.0.1' ||
      !/^qaryati_rollback_[a-f0-9]+$/.test(
        env.QARYATI_TEST_DB_DATABASE ?? '',
      ) ||
      !env.QARYATI_TEST_PG_DIRECTORY ||
      !env.QARYATI_TEST_DB_PASSWORD
    ) {
      throw new Error(
        'Run npm.cmd run test:rollback; these tests never use the application DB_* variables.',
      );
    }
    database = new DataSource({
      type: 'postgres',
      host: env.QARYATI_TEST_DB_HOST,
      port: Number(env.QARYATI_TEST_DB_PORT),
      username: env.QARYATI_TEST_DB_USERNAME,
      password: env.QARYATI_TEST_DB_PASSWORD,
      database: env.QARYATI_TEST_DB_DATABASE,
      entities: [AppUser, AuditLog, VillageName, NameOrigin],
      migrations: [
        CreateTables1700000000000,
        SeedGovernorates1700000000001,
        CreateAccessSessions1700000000002,
        AddAuditRequestIdIndex1700000000003,
      ],
      synchronize: false,
      migrationsRun: false,
      logging: false,
    });
    await database.initialize();
    const [identity] = await database.query(
      "SELECT current_setting('data_directory') AS directory, current_database() AS database",
    );
    if (
      realpathSync(identity.directory).toLowerCase() !==
        realpathSync(env.QARYATI_TEST_PG_DIRECTORY).toLowerCase() ||
      identity.database !== env.QARYATI_TEST_DB_DATABASE
    ) {
      throw new Error(
        'Isolation identity mismatch: refusing to run migrations or write tests.',
      );
    }
    await database.runMigrations();
  }, 30000);

  describe('Access session registry storage', () => {
    const issue = async () => ({
      token: 'synthetic-not-exported',
      expiresAt: Math.floor(Date.now() / 1000) + 900,
    });
    it('persists a session and revokes only the current token', async () => {
      const sessions = new AccessSessionService(database);
      const a = await sessions.create(fixture.actor, 'bearer', issue);
      const b = await sessions.create(fixture.actor, 'browser', issue);
      await sessions.assertActive(
        a.sessionId,
        fixture.actor,
        'bearer',
        a.expiresAt,
      );
      await expect(
        sessions.assertActive(
          a.sessionId,
          fixture.actor,
          'browser',
          a.expiresAt,
        ),
      ).rejects.toMatchObject({ status: 401 });
      await sessions.revokeCurrent(a.sessionId, fixture.actor, 'bearer');
      await expect(
        sessions.assertActive(
          a.sessionId,
          fixture.actor,
          'bearer',
          a.expiresAt,
        ),
      ).rejects.toMatchObject({ status: 401 });
      await sessions.assertActive(
        b.sessionId,
        fixture.actor,
        'browser',
        b.expiresAt,
      );
    });
    it('revoke-all affects both transports and permits a subsequent login', async () => {
      const sessions = new AccessSessionService(database);
      const a = await sessions.create(fixture.actor, 'bearer', issue);
      const b = await sessions.create(fixture.actor, 'browser', issue);
      await sessions.revokeAll(fixture.actor);
      for (const [session, transport] of [
        [a, 'bearer'],
        [b, 'browser'],
      ] as const)
        await expect(
          sessions.assertActive(
            session.sessionId,
            fixture.actor,
            transport,
            session.expiresAt,
          ),
        ).rejects.toMatchObject({ status: 401 });
      const c = await sessions.create(fixture.actor, 'bearer', issue);
      await sessions.assertActive(
        c.sessionId,
        fixture.actor,
        'bearer',
        c.expiresAt,
      );
    });
    it('rolls back session revocation when its caller transaction fails', async () => {
      const sessions = new AccessSessionService(database);
      const a = await sessions.create(fixture.actor, 'bearer', issue);
      await expect(
        database.transaction(async (manager) => {
          await manager.query(
            'SELECT id FROM app_user WHERE id=$1 FOR UPDATE',
            [fixture.actor],
          );
          await sessions.revokeAllWithin(manager, fixture.actor);
          throw new Error('intentional rollback');
        }),
      ).rejects.toThrow('intentional rollback');
      await sessions.assertActive(
        a.sessionId,
        fixture.actor,
        'bearer',
        a.expiresAt,
      );
    });
    it('rejects mismatched expiration, expired sessions and simultaneous repeated revocation', async () => {
      const sessions = new AccessSessionService(database),
        a = await sessions.create(fixture.actor, 'bearer', issue);
      await expect(
        sessions.assertActive(
          a.sessionId,
          fixture.actor,
          'bearer',
          a.expiresAt - 1,
        ),
      ).rejects.toMatchObject({ status: 401 });
      await Promise.all([
        sessions.revokeCurrent(a.sessionId, fixture.actor, 'bearer'),
        sessions.revokeCurrent(a.sessionId, fixture.actor, 'bearer'),
      ]);
      await expect(
        sessions.assertActive(
          a.sessionId,
          fixture.actor,
          'bearer',
          a.expiresAt,
        ),
      ).rejects.toMatchObject({ status: 401 });
      const b = await sessions.create(fixture.actor, 'bearer', issue);
      await database.query(
        "UPDATE auth_session SET created_at=clock_timestamp()-interval '20 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [b.sessionId],
      );
      await expect(
        sessions.assertActive(
          b.sessionId,
          fixture.actor,
          'bearer',
          b.expiresAt,
        ),
      ).rejects.toMatchObject({ status: 401 });
    });
    it('does not persist a session when signing fails', async () => {
      const sessions = new AccessSessionService(database);
      await expect(
        sessions.create(fixture.actor, 'bearer', async () => {
          throw new Error('signing unavailable');
        }),
      ).rejects.toThrow('signing unavailable');
      const [{ count }] = await database.query(
        'SELECT count(*)::int AS count FROM auth_session WHERE user_id=$1',
        [fixture.actor],
      );
      expect(count).toBe(0);
    });
  });

  describe('Reversible non-unique Audit request ID index', () => {
    const inspectIndex = () =>
      database.query(`
      SELECT i.indisunique AS unique, i.indisvalid AS valid,
             am.amname AS method, pg_get_indexdef(i.indexrelid) AS definition
      FROM pg_index i
      JOIN pg_class c ON c.oid=i.indexrelid
      JOIN pg_am am ON am.oid=c.relam
      WHERE i.indexrelid=to_regclass('public.idx_audit_request_id')
    `);

    it('creates a valid non-unique request_id B-tree through registered migrations', async () => {
      const [index] = await inspectIndex();
      expect(index).toMatchObject({
        unique: false,
        valid: true,
        method: 'btree',
      });
      expect(index.definition).toMatch(
        /ON public\.audit_log USING btree \(request_id\)$/,
      );
      const [applied] = await database.query(
        'SELECT count(*)::int AS count FROM migrations WHERE name=$1',
        ['AddAuditRequestIdIndex1700000000003'],
      );
      expect(applied.count).toBe(1);
      const metadata = database
        .getMetadata(AuditLog)
        .indices.find((index) => index.name === 'idx_audit_request_id');
      expect(metadata?.isUnique).toBe(false);
      expect(metadata?.columns.map((column) => column.databaseName)).toEqual([
        'request_id',
      ]);
    });

    it('preserves duplicate/null IDs, exact BIGINT pagination and all Audit data across DOWN/UP', async () => {
      const requestId = 'index-migration-' + serial;
      const ids = ['9007199254747992', '9007199254747993'];
      for (const id of ids) {
        await database.query(
          `INSERT INTO audit_log(id,user_id,entity_type,entity_id,action,request_id,new_value,created_at)
           VALUES($1,$2,'AppUser',$3,'UPDATE',$4,'{"enabled":true}',timestamptz '2026-11-20T12:00:00Z')`,
          [id, fixture.actor, fixture.target, requestId],
        );
      }
      await database.query(
        `INSERT INTO audit_log(user_id,entity_type,entity_id,action,request_id,new_value,created_at)
         VALUES($1,'AppUser',$2,'UPDATE',$3,'{"enabled":true}',timestamptz '2026-11-20T12:00:00Z'),
               ($1,'AppUser',$2,'UPDATE',NULL,NULL,timestamptz '2026-11-20T12:00:00Z'),
               ($1,'AppUser',$2,'UPDATE',NULL,NULL,timestamptz '2026-11-20T12:00:00Z')`,
        [fixture.actor, fixture.target, requestId],
      );
      const reader = new AuditReaderService(database.getRepository(AuditLog));
      const responses = async () => {
        const common = {
          requestId,
          actorUserId: fixture.actor,
          entityType: 'AppUser',
          action: AuditAction.UPDATE,
          size: 2,
        };
        return Promise.all([
          reader.findAll(
            Object.assign(new AuditQueryDto(), common, { page: 1 }),
          ),
          reader.findAll(
            Object.assign(new AuditQueryDto(), common, { page: 2 }),
          ),
          reader.findAll(
            Object.assign(new AuditQueryDto(), {
              requestId: requestId + '-missing',
            }),
          ),
        ]);
      };
      const snapshot = async () =>
        (
          await database.query(`
        SELECT count(*)::text AS count,
          md5(string_agg(to_jsonb(a)::text, '|' ORDER BY a.id)) AS digest
        FROM audit_log a
      `)
        )[0];
      const otherIndexes = async () =>
        database.query(`
        SELECT indexname,indexdef FROM pg_indexes
        WHERE schemaname='public' AND tablename='audit_log'
          AND indexname<>'idx_audit_request_id' ORDER BY indexname
      `);
      const before = await responses();
      expect(before[0]).toMatchObject({
        page: 1,
        size: 2,
        totalElements: 3,
        totalPages: 2,
      });
      expect(before[0].content.map((row) => row.id)).toEqual(
        [...ids].reverse(),
      );
      expect(before[1].content).toHaveLength(1);
      expect(before[2]).toMatchObject({
        content: [],
        totalElements: 0,
        totalPages: 0,
      });
      const dataBefore = await snapshot();
      const indexesBefore = await otherIndexes();
      try {
        await database.undoLastMigration();
        expect(await inspectIndex()).toEqual([]);
        const [removed] = await database.query(
          'SELECT count(*)::int AS count FROM migrations WHERE name=$1',
          ['AddAuditRequestIdIndex1700000000003'],
        );
        expect(removed.count).toBe(0);
        expect(await snapshot()).toEqual(dataBefore);
        expect(await otherIndexes()).toEqual(indexesBefore);
        expect(await responses()).toEqual(before);
      } finally {
        await database.runMigrations();
      }
      expect(await inspectIndex()).toHaveLength(1);
      expect(await snapshot()).toEqual(dataBefore);
      expect(await otherIndexes()).toEqual(indexesBefore);
      expect(await responses()).toEqual(before);
      await database.query('DELETE FROM audit_log WHERE id=ANY($1::bigint[])', [
        ids,
      ]);
    });
  });

  afterAll(async () => {
    if (database?.isInitialized) await database.destroy();
  });
  beforeEach(async () => {
    serial++;
    const [actor] = await database.query(
      "INSERT INTO app_user(username,email,password_hash,role) VALUES($1,$2,$3,'ADMIN') RETURNING id",
      [
        'rollback_actor_' + serial,
        'actor_' + serial + '@example.test',
        'not-a-login-credential',
      ],
    );
    const [target] = await database.query(
      "INSERT INTO app_user(username,email,password_hash,role) VALUES($1,$2,$3,'VIEWER') RETURNING id",
      [
        'rollback_target_' + serial,
        'target_' + serial + '@example.test',
        'not-a-login-credential',
      ],
    );
    const [source] = await database.query(
      "INSERT INTO source(title,source_type) VALUES('Rollback fixture','OTHER') RETURNING id",
    );
    const [village] = await database.query(
      "INSERT INTO village(slug,name_ar,governorate_id) SELECT $1,'Rollback fixture',id FROM governorate ORDER BY id LIMIT 1 RETURNING id",
      ['rollback-village-' + serial],
    );
    const [name] = await database.query(
      "INSERT INTO village_name(village_id,name,name_type,source_id) VALUES($1,'Rollback fixture','SPELLING',$2) RETURNING id",
      [village.id, source.id],
    );
    const [origin] = await database.query(
      "INSERT INTO name_origin(village_id,meaning,source_id) VALUES($1,'Rollback fixture',$2) RETURNING id",
      [village.id, source.id],
    );
    fixture = {
      actor: String(actor.id),
      target: String(target.id),
      name: String(name.id),
      origin: String(origin.id),
    };
  });

  afterEach(async () => {
    await httpApp?.close();
    httpApp = undefined;
  });

  describe('Verification adjacent BIGINT regression', () => {
    it.each([
      ['verifyVillageName', 'village_name', 'name', 'VillageName'],
      ['verifyNameOrigin', 'name_origin', 'origin', 'NameOrigin'],
    ] as const)(
      '%s changes only the exact requested row',
      async (method, table, key, entity) => {
        const ids = ['9007199254740992', '9007199254740993'];
        const parser = pgTypes.getTypeParser(20, 'text');
        pgTypes.setTypeParser(20, (value) => Number(value));
        try {
          for (const [index, id] of ids.entries()) {
            if (key === 'name') {
              await database.query(
                'INSERT INTO village_name(id,village_id,name,name_type,source_id) SELECT $1,village_id,$2,name_type,source_id FROM village_name WHERE id=$3',
                [id, 'adjacent-' + index, fixture[key]],
              );
            } else {
              await database.query(
                'INSERT INTO name_origin(id,village_id,meaning,source_id) SELECT $1,village_id,meaning,source_id FROM name_origin WHERE id=$2',
                [id, fixture[key]],
              );
            }
          }
          const read = () =>
            database.query(
              'SELECT id::text AS id,data_status,verified_by::text AS reviewer,version::text AS version FROM ' +
                table +
                ' WHERE id=ANY($1::bigint[]) ORDER BY id',
              [ids],
            );
          const snapshot = () =>
            database.query(
              "SELECT id::text AS id, to_jsonb(row)::text AS full, (to_jsonb(row) - ARRAY['data_status','verified_by','verified_at','updated_at','version'])::text AS immutable FROM " +
                table +
                ' row WHERE id=ANY($1::bigint[]) ORDER BY id',
              [ids],
            );
          const originalRows = await snapshot();
          const before = await read();
          const service = new VerificationService(database, audit);
          let response:
            Awaited<ReturnType<VerificationService[typeof method]>> | undefined;
          let failure: string | undefined;
          try {
            response = await service[method](
              ids[1],
              DataStatus.VERIFIED,
              fixture.actor,
            );
          } catch (error) {
            failure =
              (error as { driverError?: { code?: string } }).driverError
                ?.code ?? 'unexpected-error';
          }
          const after = await read();
          const logs = await database.query(
            'SELECT entity_id::text AS id, action FROM audit_log WHERE entity_type=$1 AND entity_id=ANY($2::bigint[]) ORDER BY id',
            [entity, ids],
          );
          console.log(
            JSON.stringify({
              probe: 'Verification adjacent BIGINT',
              method,
              requestedId: ids[1],
              returnedId: response?.id,
              databaseErrorCode: failure,
              before,
              after,
              audit: logs,
            }),
          );
          expect(failure).toBeUndefined();
          expect(after[0]).toEqual(before[0]);
          const finalRows = await snapshot();
          expect(finalRows[0].full).toBe(originalRows[0].full);
          expect(finalRows[1].immutable).toBe(originalRows[1].immutable);
          expect(after[1]).toMatchObject({
            id: ids[1],
            data_status: 'VERIFIED',
            reviewer: fixture.actor,
            version: '1',
          });
          expect(logs).toEqual([{ id: ids[1], action: 'VERIFY' }]);
          expect(String(response!.id)).toBe(ids[1]);
        } finally {
          await database.query(
            'DELETE FROM audit_log WHERE entity_type=$1 AND entity_id=ANY($2::bigint[])',
            [entity, ids],
          );
          await database.query(
            'DELETE FROM ' + table + ' WHERE id=ANY($1::bigint[])',
            [ids],
          );
          pgTypes.setTypeParser(20, parser);
        }
      },
    );
  });

  // Uses production guards/controllers/services and the independently verified database.
  // Tokens are generated in memory, never exported; no login budget is relaxed.
  const registeredToken = async (
    id: string,
    transport: 'bearer' | 'browser' = 'bearer',
  ) => {
    const tokens = httpApp!.get(AccessTokenService);
    const issued = await new AccessSessionService(database).create(
      id,
      transport,
      async (user, sessionId) => {
        const token =
          transport === 'browser'
            ? await tokens.issueBrowser(user, sessionId)
            : await tokens.issue(user, sessionId);
        const claims =
          transport === 'browser'
            ? await tokens.verifyBrowser(token)
            : await tokens.verify(token);
        return { token, expiresAt: claims.exp };
      },
    );
    return issued.token;
  };
  const http = async (
    auditService: AuditService = audit,
    browser = false,
    secret = randomBytes(48).toString('hex'),
  ) => {
    const randomBrowserSecret = randomBytes(48).toString('hex');
    const users = new UsersService(
      database.getRepository(AppUser),
      database,
      auditService,
      new AccessSessionService(database),
    );
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [VerificationController],
      providers: [
        {
          provide: VerificationService,
          useValue: new VerificationService(database, auditService),
        },
      ],
    })
      .overrideProvider(AccessSessionService)
      .useValue(new AccessSessionService(database))
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) =>
          (
            ({
              JWT_SECRET: secret,
              ...(browser
                ? {
                    BROWSER_AUTH_ENABLED: 'true',
                    NODE_ENV: 'test',
                    BROWSER_AUTH_ALLOW_LOCAL_HTTP: 'true',
                    BROWSER_AUTH_TRUSTED_ORIGINS: 'http://127.0.0.1:43119',
                    BROWSER_AUTH_CSRF_SECRET: randomBrowserSecret,
                  }
                : {}),
            }) as Record<string, string>
          )[key],
      })
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue(database.getRepository(AppUser))
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue(database.getRepository(AuditLog))
      .overrideProvider(UsersService)
      .useValue(users)
      .compile();
    httpApp = module.createNestApplication();
    const middleware = new RequestIdMiddleware();
    httpApp.use(middleware.use.bind(middleware));
    httpApp.useGlobalFilters(new HttpExceptionFilter());
    httpApp.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await httpApp.init();
    const account = await users.findById(fixture.actor);
    const token = account?.enabled ? await registeredToken(fixture.actor) : '';
    return {
      get: (query: object = {}, authorized = true) => {
        const call = request(httpApp!.getHttpServer())
          .get('/api/v1/audit-logs')
          .query(query)
          .expect('Cache-Control', 'no-store')
          .expect('Pragma', 'no-cache');
        return authorized ? call.set('Authorization', 'Bearer ' + token) : call;
      },
      post: (body: object, id: string) =>
        request(httpApp!.getHttpServer())
          .post('/api/v1/users')
          .expect('Cache-Control', 'no-store')
          .expect('Pragma', 'no-cache')
          .set('Authorization', 'Bearer ' + token)
          .set('X-Request-Id', id)
          .send(body),
      patch: (path: string, body: object, id?: string) => {
        const call = request(httpApp!.getHttpServer())
          .patch(path)
          .expect('Cache-Control', 'no-store')
          .expect('Pragma', 'no-cache')
          .set('Authorization', 'Bearer ' + token);
        if (id !== undefined) call.set('X-Request-Id', id);
        return call.send(body);
      },
    };
  };
  it('rejects signed but unregistered JWTs and accepts registered login sessions', async () => {
    await http();
    const tokens = httpApp!.get(AccessTokenService);
    const token = await tokens.issue({ id: fixture.actor, role: Role.ADMIN });
    await request(httpApp!.getHttpServer())
      .get('/api/v1/users')
      .auth(token, { type: 'bearer' })
      .expect(401);
    const registered = await registeredToken(fixture.actor);
    await request(httpApp!.getHttpServer())
      .get('/api/v1/users')
      .auth(registered, { type: 'bearer' })
      .expect(200);
  });
  describe('Session logout over real HTTP and PostgreSQL', () => {
    it('Bearer logout revokes only the presented token and preserves the response envelope', async () => {
      await http();
      const server = httpApp!.getHttpServer();
      const a = await registeredToken(fixture.actor),
        b = await registeredToken(fixture.actor);
      const res = await request(server)
        .post('/api/v1/auth/logout')
        .auth(a, { type: 'bearer' })
        .set('X-Request-Id', 'session-logout')
        .expect(204);
      expect(res.text).toBe('');
      expect(res.headers['cache-control']).toBe('no-store');
      await request(server)
        .get('/api/v1/users')
        .auth(a, { type: 'bearer' })
        .expect(401);
      await request(server)
        .get('/api/v1/users')
        .auth(b, { type: 'bearer' })
        .expect(200);
    });
    it('logout-all revokes Bearer and Browser sessions without adding business Audit rows', async () => {
      await http(audit, true);
      const server = httpApp!.getHttpServer();
      const a = await registeredToken(fixture.actor),
        b = await registeredToken(fixture.actor, 'browser');
      const before = await auditCount();
      await request(server)
        .post('/api/v1/auth/logout-all')
        .auth(a, { type: 'bearer' })
        .expect(204);
      await request(server)
        .get('/api/v1/users')
        .auth(a, { type: 'bearer' })
        .expect(401);
      await request(server)
        .get('/api/v1/users')
        .set('Cookie', 'qaryati_dev_access=' + b)
        .expect(401);
      expect(await auditCount()).toBe(before);
    });
    it('Browser logout requires CSRF then revokes the copied authentication cookie', async () => {
      await http(audit, true);
      const server = httpApp!.getHttpServer(),
        origin = 'http://127.0.0.1:43119';
      const b = await registeredToken(fixture.actor, 'browser'),
        cookie = 'qaryati_dev_access=' + b;
      await request(server)
        .post('/api/v1/auth/logout')
        .set('Origin', origin)
        .set('Cookie', cookie)
        .expect(401);
      await request(server)
        .post('/api/v1/auth/browser/logout')
        .set('Origin', origin)
        .set('Cookie', cookie)
        .expect(403);
      const csrf = await request(server)
        .get('/api/v1/auth/browser/csrf?purpose=session')
        .set('Origin', origin)
        .set('Cookie', cookie)
        .expect(200);
      const csrfCookie = csrf.headers['set-cookie'][0].split(';')[0];
      const result = await request(server)
        .post('/api/v1/auth/browser/logout')
        .set('Origin', origin)
        .set('Cookie', [cookie, csrfCookie])
        .set('X-CSRF-Token', csrf.body.csrfToken)
        .expect(204);
      expect(result.headers['set-cookie']).toHaveLength(2);
      await request(server)
        .get('/api/v1/users')
        .set('Cookie', cookie)
        .expect(401);
    });
  });
  describe('Account deactivation and sessions are atomic', () => {
    it('keeps old sessions revoked after reactivation', async () => {
      await http();
      const sessions = new AccessSessionService(database);
      const token = await registeredToken(fixture.target);
      const claims = await httpApp!.get(AccessTokenService).verify(token);
      const users = httpApp!.get(UsersService);
      await users.updateStatus(fixture.target, false, fixture.actor);
      await users.updateStatus(fixture.target, true, fixture.actor);
      await expect(
        sessions.assertActive(claims.jti, fixture.target, 'bearer', claims.exp),
      ).rejects.toMatchObject({ status: 401 });
      const fresh = await registeredToken(fixture.target);
      const current = await httpApp!.get(AccessTokenService).verify(fresh);
      await sessions.assertActive(
        current.jti,
        fixture.target,
        'bearer',
        current.exp,
      );
    });
    it('rolls back deactivation, session revocation and inserted Audit together', async () => {
      await http();
      const token = await registeredToken(fixture.target);
      const claims = await httpApp!.get(AccessTokenService).verify(token);
      const before = await auditCount();
      const failed = {
        record: async (manager: EntityManager, input: CreateAuditLogInput) => {
          await audit.record(manager, input);
          throw new Error('synthetic audit failure');
        },
      } as AuditService;
      const service = new UsersService(
        database.getRepository(AppUser),
        database,
        failed,
        new AccessSessionService(database),
      );
      await expect(
        service.updateStatus(fixture.target, false, fixture.actor),
      ).rejects.toThrow('synthetic audit failure');
      const [user] = await database.query(
        'SELECT enabled FROM app_user WHERE id=$1',
        [fixture.target],
      );
      expect(user.enabled).toBe(true);
      expect(await auditCount()).toBe(before);
      await new AccessSessionService(database).assertActive(
        claims.jti,
        fixture.target,
        'bearer',
        claims.exp,
      );
    });
  });
  describe('Access-session concurrent transactions and security boundaries', () => {
    const waitForSessions = async (pid: number, count: number) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const rows = await database.query(
          'WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting p ON p.pid=ANY(pg_blocking_pids(a.pid))) SELECT DISTINCT pid FROM waiting',
          [pid],
        );
        if (rows.length >= count) return rows.length;
      }
      throw new Error('Independent session transaction waiters not observed');
    };
    it.each(['logout-all', 'disable'] as const)(
      'serializes login against %s using independent row-lock waiters',
      async (operation) => {
        await http();
        const sessions = new AccessSessionService(database);
        const gate = database.createQueryRunner();
        await gate.connect();
        await gate.startTransaction('READ COMMITTED');
        let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
        try {
          const [{ pid }] = await gate.query('SELECT pg_backend_pid() AS pid');
          await gate.query('SELECT id FROM app_user WHERE id=$1 FOR UPDATE', [
            fixture.target,
          ]);
          const login = registeredToken(fixture.target);
          const mutation =
            operation === 'disable'
              ? httpApp!
                  .get(UsersService)
                  .updateStatus(fixture.target, false, fixture.actor)
              : sessions.revokeAll(fixture.target);
          pending = Promise.allSettled([login, mutation]);
          const waiters = await waitForSessions(pid, 2);
          expect(waiters).toBeGreaterThanOrEqual(2);
          await gate.commitTransaction();
          const outcomes = await pending;
          expect(outcomes[1].status).toBe('fulfilled');
          const rows = await database.query(
            'SELECT id::text,revoked_at FROM auth_session WHERE user_id=$1',
            [fixture.target],
          );
          if (operation === 'disable') {
            expect(rows.every((r: any) => r.revoked_at !== null)).toBe(true);
            if (outcomes[0].status === 'rejected')
              expect(outcomes[0].reason).toMatchObject({ status: 401 });
          } else {
            // Either ordering is permitted; each operation is serialized on the account.
            expect(outcomes[0].status).toBe('fulfilled');
            expect(rows).toHaveLength(1);
          }
          console.log(
            JSON.stringify({
              probe: 'Access-session account serialization',
              operation,
              independentWaiters: waiters,
              login: outcomes[0].status,
              active: rows.filter((r: any) => !r.revoked_at).length,
            }),
          );
        } finally {
          if (gate.isTransactionActive) await gate.rollbackTransaction();
          if (pending) await pending;
          await gate.release();
        }
      },
    );
    it('revokes a committed login when logout-all is ordered after it', async () => {
      const sessions = new AccessSessionService(database);
      let entered!: () => void, release!: () => void;
      const locked = new Promise<void>((r) => (entered = r)),
        permit = new Promise<void>((r) => (release = r));
      const login = sessions.create(fixture.target, 'bearer', async () => {
        entered();
        await permit;
        return {
          token: 'synthetic',
          expiresAt: Math.floor(Date.now() / 1000) + 900,
        };
      });
      await locked;
      let logout: Promise<void> | undefined;
      try {
        const [row] = await database.query(
          "SELECT pid FROM pg_stat_activity WHERE query LIKE 'SELECT id::text AS id,%' AND state='idle in transaction' ORDER BY query_start DESC LIMIT 1",
        );
        expect(row).toBeDefined();
        logout = sessions.revokeAll(fixture.target);
        await waitForSessions(row.pid, 1);
        release();
        const issued = await login;
        await logout;
        await expect(
          sessions.assertActive(
            issued.sessionId,
            fixture.target,
            'bearer',
            issued.expiresAt,
          ),
        ).rejects.toMatchObject({ status: 401 });
      } finally {
        release();
        await login;
        if (logout) await logout;
      }
    });
    it('accepts a new login ordered after logout-all commits', async () => {
      const sessions = new AccessSessionService(database),
        gate = database.createQueryRunner();
      await gate.connect();
      await gate.startTransaction('READ COMMITTED');
      let login: ReturnType<AccessSessionService['create']> | undefined;
      try {
        const [{ pid }] = await gate.query('SELECT pg_backend_pid() AS pid');
        await gate.query('SELECT id FROM app_user WHERE id=$1 FOR UPDATE', [
          fixture.target,
        ]);
        await sessions.revokeAllWithin(gate.manager, fixture.target);
        login = sessions.create(fixture.target, 'bearer', async () => ({
          token: 'synthetic',
          expiresAt: Math.floor(Date.now() / 1000) + 900,
        }));
        await waitForSessions(pid, 1);
        await gate.commitTransaction();
        const issued = await login;
        await sessions.assertActive(
          issued.sessionId,
          fixture.target,
          'bearer',
          issued.expiresAt,
        );
      } finally {
        if (gate.isTransactionActive) await gate.rollbackTransaction();
        if (login) await login;
        await gate.release();
      }
    });
    it('fails closed on store errors with safe 500 and no-store', async () => {
      await http();
      const token = await registeredToken(fixture.actor),
        sessions = httpApp!.get(AccessSessionService);
      const fault = jest
        .spyOn(sessions, 'assertActive')
        .mockRejectedValueOnce(new Error('synthetic-secret-diagnostic'));
      try {
        const response = await request(httpApp!.getHttpServer())
          .get('/api/v1/users')
          .auth(token, { type: 'bearer' })
          .set('X-Request-Id', 'session-store-outage')
          .expect(500);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.body.requestId).toBe('session-store-outage');
        expect(JSON.stringify(response.body)).not.toContain(
          'synthetic-secret-diagnostic',
        );
      } finally {
        fault.mockRestore();
      }
    });
    it('Cookie logout-all rejects missing CSRF and mixed credentials then revokes all on success', async () => {
      await http(audit, true);
      const server = httpApp!.getHttpServer(),
        origin = 'http://127.0.0.1:43119';
      const browser = await registeredToken(fixture.actor, 'browser'),
        bearer = await registeredToken(fixture.actor),
        cookie = 'qaryati_dev_access=' + browser;
      await request(server)
        .post('/api/v1/auth/logout-all')
        .set('Cookie', cookie)
        .set('Origin', origin)
        .expect(403);
      await request(server)
        .post('/api/v1/auth/logout-all')
        .set('Cookie', cookie)
        .set('Origin', origin)
        .auth(bearer, { type: 'bearer' })
        .expect(401);
      const csrf = await request(server)
        .get('/api/v1/auth/browser/csrf?purpose=session')
        .set('Cookie', cookie)
        .set('Origin', origin)
        .expect(200);
      await request(server)
        .post('/api/v1/auth/logout-all')
        .set('Cookie', [cookie, csrf.headers['set-cookie'][0].split(';')[0]])
        .set('Origin', origin)
        .set('X-CSRF-Token', csrf.body.csrfToken)
        .expect(204);
      await request(server)
        .get('/api/v1/users')
        .auth(bearer, { type: 'bearer' })
        .expect(401);
    });
    it('preserves distinct adjacent BIGINT identities in session rows', async () => {
      const ids = ['9007199254741992', '9007199254741993'];
      for (const [index, id] of ids.entries())
        await database.query(
          "INSERT INTO app_user(id,username,email,password_hash,role) VALUES($1,$2,$3,$4,'VIEWER')",
          [
            id,
            'session_bigint_' + index,
            'session_bigint_' + index + '@example.test',
            'synthetic',
          ],
        );
      const sessions = new AccessSessionService(database);
      try {
        const a = await sessions.create(ids[0], 'bearer', async () => ({
          token: 'synthetic',
          expiresAt: Math.floor(Date.now() / 1000) + 900,
        }));
        await expect(
          sessions.assertActive(a.sessionId, ids[1], 'bearer', a.expiresAt),
        ).rejects.toMatchObject({ status: 401 });
        const [row] = await database.query(
          'SELECT user_id::text AS id FROM auth_session WHERE id=$1',
          [a.sessionId],
        );
        expect(row.id).toBe(ids[0]);
      } finally {
        await database.query(
          'DELETE FROM auth_session WHERE user_id=ANY($1::bigint[])',
          [ids],
        );
        await database.query(
          'DELETE FROM app_user WHERE id=ANY($1::bigint[])',
          [ids],
        );
      }
    });
  });

  describe('Advanced authentication boundaries with real PostgreSQL', () => {
    const origin = 'http://127.0.0.1:43119';
    const until = async (promise: Promise<unknown>) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          promise,
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('Controlled boundary was not reached')),
              5000,
            );
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    const blockedBy = async (pid: number, count: number) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const rows = await database.query(
          'WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting p ON p.pid=ANY(pg_blocking_pids(a.pid))) SELECT DISTINCT pid FROM waiting',
          [pid],
        );
        if (rows.length >= count) return rows.length;
      }
      throw new Error('Independent blocked transactions were not observed');
    };
    const cookieCsrf = async (token: string) => {
      const auth = 'qaryati_dev_access=' + token;
      const response = await request(httpApp!.getHttpServer())
        .get('/api/v1/auth/browser/csrf?purpose=session')
        .set('Cookie', auth)
        .set('Origin', origin)
        .expect(200);
      return {
        cookies: [auth, response.headers['set-cookie'][0].split(';')[0]],
        header: response.body.csrfToken as string,
      };
    };
    it.each(['subject', 'transport', 'expiration'] as const)(
      'rejects a correctly signed token with mismatched registered %s over HTTP',
      async (kind) => {
        const secret = randomBytes(48).toString('hex');
        await http(audit, true, secret);
        const ids = ['9007199254758992', '9007199254758993'];
        for (const [index, id] of ids.entries())
          await database.query(
            "INSERT INTO app_user(id,username,email,password_hash,role) VALUES($1,$2,$3,$4,'ADMIN')",
            [
              id,
              'binding_' + serial + '_' + index,
              'binding_' + serial + '_' + index + '@example.test',
              'synthetic-not-a-login-credential',
            ],
          );
        try {
          const valid = await registeredToken(
            ids[0],
            kind === 'transport' ? 'browser' : 'bearer',
          );
          const server = httpApp!.getHttpServer();
          const positive = request(server).get('/api/v1/users');
          if (kind === 'transport')
            positive.set('Cookie', 'qaryati_dev_access=' + valid);
          else positive.auth(valid, { type: 'bearer' });
          await positive.expect(200);
          const jwt = httpApp!.get(JwtService),
            claims = jwt.decode(valid) as Record<string, unknown>;
          if (kind === 'subject') claims.sub = ids[1];
          if (kind === 'transport') delete claims.aud;
          if (kind === 'expiration') claims.exp = Number(claims.exp) - 1;
          // Test fixture has signing authority to isolate registry binding from signature rejection.
          const signed = new JwtService({
            secret,
            signOptions: { algorithm: 'HS256' },
          }).sign(claims);
          const users = httpApp!.get(UsersService),
            lookup = jest.spyOn(users, 'findById');
          try {
            const response = await request(server)
              .get('/api/v1/users')
              .auth(signed, { type: 'bearer' })
              .set('X-Request-Id', 'binding-rejected-' + serial)
              .expect(401);
            expect(response.body).toMatchObject({
              code: 'UNAUTHORIZED',
              requestId: 'binding-rejected-' + serial,
            });
            expect(response.headers['cache-control']).toBe('no-store');
            expect(lookup).not.toHaveBeenCalled();
          } finally {
            lookup.mockRestore();
          }
        } finally {
          await database.query(
            'DELETE FROM auth_session WHERE user_id=ANY($1::bigint[])',
            [ids],
          );
          await database.query(
            'DELETE FROM app_user WHERE id=ANY($1::bigint[])',
            [ids],
          );
        }
      },
    );
    it.each(['bearer', 'browser'] as const)(
      'rejects payload tampering before registry access for an active %s session',
      async (transport) => {
        await http(audit, true);
        const valid = await registeredToken(fixture.actor, transport),
          server = httpApp!.getHttpServer();
        const initial = request(server).get('/api/v1/users');
        if (transport === 'browser')
          initial.set('Cookie', 'qaryati_dev_access=' + valid);
        else initial.auth(valid, { type: 'bearer' });
        await initial.expect(200);
        const parts = valid.split('.'),
          claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
        claims.sub = fixture.target;
        parts[1] = Buffer.from(JSON.stringify(claims)).toString('base64url');
        const tampered = parts.join('.');
        const store = jest.spyOn(
          httpApp!.get(AccessSessionService),
          'assertActive',
        );
        try {
          const call = request(server).get('/api/v1/users');
          if (transport === 'browser')
            call.set('Cookie', 'qaryati_dev_access=' + tampered);
          else call.auth(tampered, { type: 'bearer' });
          await call.expect(401);
          expect(store).not.toHaveBeenCalled();
        } finally {
          store.mockRestore();
        }
      },
    );
    it.each([
      ['bearer', 'logout'],
      ['browser', 'logout'],
      ['bearer', 'logout-all'],
      ['bearer', 'suspend'],
    ] as const)(
      'separates authorized-before versus started-after for %s %s',
      async (transport, operation) => {
        await http(audit, true);
        await database.query("UPDATE app_user SET role='ADMIN' WHERE id=$1", [
          fixture.target,
        ]);
        const server = httpApp!.getHttpServer(),
          token = await registeredToken(fixture.target, transport),
          admin = await registeredToken(fixture.actor);
        const csrf =
          transport === 'browser' ? await cookieCsrf(token) : undefined;
        const users = httpApp!.get(UsersService),
          original = users.findAll.bind(users);
        let reached!: () => void, release!: () => void;
        const atController = new Promise<void>((r) => (reached = r)),
          permit = new Promise<void>((r) => (release = r));
        const held = jest
          .spyOn(users, 'findAll')
          .mockImplementationOnce(async () => {
            reached();
            await permit;
            return original();
          });
        const before = await auditCount(),
          priorId = 'authorized-before-' + serial,
          afterId = 'started-after-' + serial,
          changeId = 'revocation-ack-' + serial;
        const started = request(server)
          .get('/api/v1/users')
          .set('X-Request-Id', priorId);
        if (transport === 'browser')
          started.set('Cookie', csrf!.cookies).set('Origin', origin);
        else started.auth(token, { type: 'bearer' });
        const pending = started.then((response) => response);
        try {
          await until(atController); // Both authentication and role guards have completed.
          let mutation: request.Test;
          if (operation === 'suspend')
            mutation = request(server)
              .patch('/api/v1/users/' + fixture.target + '/status')
              .auth(admin, { type: 'bearer' })
              .send({ enabled: false });
          else
            mutation = request(server).post(
              transport === 'browser'
                ? '/api/v1/auth/browser/logout'
                : '/api/v1/auth/' + operation,
            );
          if (operation !== 'suspend') {
            if (transport === 'browser')
              mutation
                .set('Cookie', csrf!.cookies)
                .set('Origin', origin)
                .set('X-CSRF-Token', csrf!.header);
            else mutation.auth(token, { type: 'bearer' });
          }
          await mutation
            .set('X-Request-Id', changeId)
            .expect(operation === 'suspend' ? 200 : 204);
          const after = request(server)
            .get('/api/v1/users')
            .set('X-Request-Id', afterId);
          if (transport === 'browser')
            after.set('Cookie', csrf!.cookies).set('Origin', origin);
          else after.auth(token, { type: 'bearer' });
          const rejected = await after.expect(401);
          expect(rejected.headers['cache-control']).toBe('no-store');
          expect(rejected.body.requestId).toBe(afterId);
          expect(held).toHaveBeenCalledTimes(1);
          release();
          const completed = await pending;
          expect(completed.status).toBe(200);
          expect(completed.headers['x-request-id']).toBe(priorId);
          expect(completed.headers['cache-control']).toBe('no-store');
          expect(await auditCount()).toBe(
            before + (operation === 'suspend' ? 1 : 0),
          );
          if (operation === 'suspend') {
            const [log] = await database.query(
              'SELECT user_id::text AS actor,entity_id::text AS target,request_id,new_value FROM audit_log WHERE request_id=$1',
              [changeId],
            );
            expect(log).toMatchObject({
              actor: fixture.actor,
              target: fixture.target,
              request_id: changeId,
              new_value: { enabled: false },
            });
          }
          console.log(
            JSON.stringify({
              probe: 'Deterministic authorization boundary',
              transport,
              operation,
              beforeAuthenticated: completed.status,
              afterAcknowledgement: rejected.status,
            }),
          );
        } finally {
          release();
          await pending;
          held.mockRestore();
        }
      },
    );
    it('ignores other-user identifiers in logout-all and preserves their independent sessions', async () => {
      await http(audit, true);
      const server = httpApp!.getHttpServer(),
        admin = await registeredToken(fixture.actor),
        viewer = await registeredToken(fixture.target),
        browser = await registeredToken(fixture.target, 'browser');
      const before = await auditCount();
      await request(server)
        .get('/api/v1/users')
        .auth(viewer, { type: 'bearer' })
        .expect(403);
      await request(server)
        .post('/api/v1/auth/logout-all')
        .auth(viewer, { type: 'bearer' })
        .send({ userId: fixture.actor, id: fixture.actor, role: 'ADMIN' })
        .expect(204);
      await request(server)
        .get('/api/v1/users')
        .auth(viewer, { type: 'bearer' })
        .expect(401);
      await request(server)
        .get('/api/v1/users')
        .set('Cookie', 'qaryati_dev_access=' + browser)
        .expect(401);
      await request(server)
        .get('/api/v1/users')
        .auth(admin, { type: 'bearer' })
        .expect(200);
      expect(await auditCount()).toBe(before);
    });
    it('serializes two already-authorized logout-all requests without leaving an active session', async () => {
      await http();
      const tokens = await Promise.all([
          registeredToken(fixture.actor),
          registeredToken(fixture.actor),
        ]),
        gate = database.createQueryRunner();
      await gate.connect();
      await gate.startTransaction('READ COMMITTED');
      let pending: Promise<request.Response[]> | undefined;
      const before = await auditCount();
      try {
        const [{ pid }] = await gate.query('SELECT pg_backend_pid() AS pid');
        await gate.query('SELECT id FROM app_user WHERE id=$1 FOR UPDATE', [
          fixture.actor,
        ]);
        pending = Promise.all(
          tokens.map((token) =>
            request(httpApp!.getHttpServer())
              .post('/api/v1/auth/logout-all')
              .auth(token, { type: 'bearer' })
              .then((r) => r),
          ),
        );
        const waiters = await blockedBy(pid, 2);
        expect(waiters).toBeGreaterThanOrEqual(2);
        await gate.commitTransaction();
        const responses = await pending;
        expect(responses.map((r) => r.status)).toEqual([204, 204]);
        for (const token of tokens)
          await request(httpApp!.getHttpServer())
            .get('/api/v1/users')
            .auth(token, { type: 'bearer' })
            .expect(401);
        const [{ active }] = await database.query(
          'SELECT count(*)::int AS active FROM auth_session WHERE user_id=$1 AND revoked_at IS NULL',
          [fixture.actor],
        );
        expect(active).toBe(0);
        expect(await auditCount()).toBe(before);
        console.log(
          JSON.stringify({
            probe: 'Concurrent logout-all',
            independentWaiters: waiters,
            statuses: responses.map((r) => r.status),
            active,
          }),
        );
      } finally {
        if (gate.isTransactionActive) await gate.rollbackTransaction();
        if (pending) await pending;
        await gate.release();
      }
    });
    it.each(['read', 'bearer-logout', 'browser-logout', 'logout-all'] as const)(
      'fails closed on actual PostgreSQL permission denial during %s',
      async (kind) => {
        await http(audit, true);
        const server = httpApp!.getHttpServer(),
          transport = kind === 'browser-logout' ? 'browser' : 'bearer',
          token = await registeredToken(fixture.actor, transport);
        const csrf =
          transport === 'browser' ? await cookieCsrf(token) : undefined;
        const role = 'qaryati_security_' + randomBytes(8).toString('hex');
        let restricted: DataSource | undefined, observedCode: unknown;
        const spies: jest.SpyInstance[] = [];
        const before = await auditCount();
        await database.query('CREATE ROLE ' + role + ' NOLOGIN');
        try {
          await database.query('GRANT USAGE ON SCHEMA public TO ' + role);
          if (kind !== 'read') {
            await database.query('GRANT SELECT ON auth_session TO ' + role);
            await database.query('GRANT SELECT,UPDATE ON app_user TO ' + role);
          }
          restricted = new DataSource({
            type: 'postgres',
            host: process.env.QARYATI_TEST_DB_HOST,
            port: Number(process.env.QARYATI_TEST_DB_PORT),
            username: process.env.QARYATI_TEST_DB_USERNAME,
            password: process.env.QARYATI_TEST_DB_PASSWORD,
            database: process.env.QARYATI_TEST_DB_DATABASE,
            extra: { max: 1, options: '-c role=' + role },
            entities: [],
            migrations: [],
            synchronize: false,
            migrationsRun: false,
            logging: false,
          });
          await restricted.initialize();
          const [{ current_user }] = await restricted.query(
            'SELECT current_user',
          );
          expect(current_user).toBe(role);
          const actual = new AccessSessionService(restricted),
            sessions = httpApp!.get(AccessSessionService);
          const capture = async (operation: () => Promise<void>) => {
            try {
              await operation();
            } catch (error) {
              observedCode = (error as { driverError?: { code?: string } })
                .driverError?.code;
              throw error;
            }
          };
          spies.push(
            jest
              .spyOn(sessions, 'assertActive')
              .mockImplementation((...args) =>
                capture(() => actual.assertActive(...args)),
              ),
          );
          if (kind === 'logout-all')
            spies.push(
              jest
                .spyOn(sessions, 'revokeAll')
                .mockImplementation((id) =>
                  capture(() => actual.revokeAll(id)),
                ),
            );
          else if (kind !== 'read')
            spies.push(
              jest
                .spyOn(sessions, 'revokeCurrent')
                .mockImplementation((...args) =>
                  capture(() => actual.revokeCurrent(...args)),
                ),
            );
          const business = jest.spyOn(httpApp!.get(UsersService), 'findAll');
          spies.push(business);
          const call =
            kind === 'read'
              ? request(server).get('/api/v1/users')
              : request(server).post(
                  kind === 'browser-logout'
                    ? '/api/v1/auth/browser/logout'
                    : kind === 'logout-all'
                      ? '/api/v1/auth/logout-all'
                      : '/api/v1/auth/logout',
                );
          if (transport === 'browser')
            call
              .set('Cookie', csrf!.cookies)
              .set('Origin', origin)
              .set('X-CSRF-Token', csrf!.header);
          else call.auth(token, { type: 'bearer' });
          const rid = 'sql-failure-' + serial,
            response = await call.set('X-Request-Id', rid).expect(500);
          expect(observedCode).toBe('42501');
          expect(response.body).toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
            requestId: rid,
          });
          expect(response.headers['cache-control']).toBe('no-store');
          expect(response.headers['set-cookie']).toBeUndefined();
          expect(business).not.toHaveBeenCalled();
          for (const forbidden of [
            token,
            role,
            'permission denied',
            'SELECT 1',
            'UPDATE auth_session',
          ])
            expect(response.text).not.toContain(forbidden);
          const [{ revoked }] = await database.query(
            'SELECT count(*)::int AS revoked FROM auth_session WHERE user_id=$1 AND revoked_at IS NOT NULL',
            [fixture.actor],
          );
          expect(revoked).toBe(0);
          expect(await auditCount()).toBe(before);
          for (const spy of spies.splice(0)) spy.mockRestore();
          const recovery = request(server).get('/api/v1/users');
          if (transport === 'browser') recovery.set('Cookie', csrf!.cookies);
          else recovery.auth(token, { type: 'bearer' });
          await recovery.expect(200);
        } finally {
          for (const spy of spies) spy.mockRestore();
          if (restricted?.isInitialized) await restricted.destroy();
          await database.query('DROP OWNED BY ' + role);
          await database.query('DROP ROLE ' + role);
        }
      },
    );
    it('rolls back status and all session changes on a real SQL failure before Audit, then permits recovery', async () => {
      await http();
      const token = await registeredToken(fixture.target),
        claims = await httpApp!.get(AccessTokenService).verify(token),
        sessions = new AccessSessionService(database);
      const original = sessions.revokeAllWithin.bind(sessions),
        failing = jest
          .spyOn(sessions, 'revokeAllWithin')
          .mockImplementationOnce(async (manager, id) => {
            await original(manager, id);
            await manager.query('SELECT 1/0');
          });
      const writer = {
        record: jest.fn((manager: EntityManager, input: CreateAuditLogInput) =>
          audit.record(manager, input),
        ),
      } as unknown as AuditService;
      const service = new UsersService(
          database.getRepository(AppUser),
          database,
          writer,
          sessions,
        ),
        before = await auditCount();
      try {
        await expect(
          service.updateStatus(fixture.target, false, fixture.actor),
        ).rejects.toMatchObject({ driverError: { code: '22012' } });
        expect(writer.record).not.toHaveBeenCalled();
        const [account] = await database.query(
          'SELECT enabled FROM app_user WHERE id=$1',
          [fixture.target],
        );
        expect(account.enabled).toBe(true);
        expect(await auditCount()).toBe(before);
        await sessions.assertActive(
          claims.jti,
          fixture.target,
          'bearer',
          claims.exp,
        );
      } finally {
        failing.mockRestore();
      }
      await requestContext.run(
        { requestId: 'session-rollback-recovery-' + serial },
        () => service.updateStatus(fixture.target, false, fixture.actor),
      );
      await expect(
        sessions.assertActive(claims.jti, fixture.target, 'bearer', claims.exp),
      ).rejects.toMatchObject({ status: 401 });
      const [log] = await database.query(
        'SELECT user_id::text AS actor,entity_id::text AS target,request_id FROM audit_log WHERE request_id=$1',
        ['session-rollback-recovery-' + serial],
      );
      expect(log).toEqual({
        actor: fixture.actor,
        target: fixture.target,
        request_id: 'session-rollback-recovery-' + serial,
      });
      expect(await auditCount()).toBe(before + 1);
    });
  });
  describe.each([false, true])(
    'JWT temporal claims against isolated PostgreSQL (browser=%s)',
    (browser) => {
      const patches: [string, Record<string, unknown>][] = [
        ['missing exp', { exp: undefined }],
        ['missing iat', { iat: undefined }],
        ['fractional iat', { iat: 1.5 }],
        ['negative iat', { iat: -1 }],
        ['unsafe exp', { exp: Number.MAX_SAFE_INTEGER + 1 }],
      ];
      it.each(patches)(
        'rejects %s before database account lookup',
        async (_name, patch) => {
          const secret = randomBytes(48).toString('hex');
          await http(audit, browser, secret);
          const baseline = await registeredToken(
            fixture.actor,
            browser ? 'browser' : 'bearer',
          );
          const positive = request(httpApp!.getHttpServer()).get(
            '/api/v1/users',
          );
          if (browser) positive.set('Cookie', 'qaryati_dev_access=' + baseline);
          else positive.auth(baseline, { type: 'bearer' });
          await positive.expect(200);
          const original = httpApp!.get(JwtService).decode(baseline) as Record<
            string,
            unknown
          >;
          const payload = { ...original, ...patch };
          const data =
            Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
              'base64url',
            ) +
            '.' +
            Buffer.from(JSON.stringify(payload)).toString('base64url');
          const token =
            data +
            '.' +
            createHmac('sha256', secret).update(data).digest('base64url');
          const lookup = jest.spyOn(httpApp!.get(UsersService), 'findById');
          const registry = jest.spyOn(
            httpApp!.get(AccessSessionService),
            'assertActive',
          );
          try {
            const call = request(httpApp!.getHttpServer())
              .get('/api/v1/users')
              .set('X-Request-Id', 'temporal-rejected-request');
            if (browser) call.set('Cookie', 'qaryati_dev_access=' + token);
            else call.auth(token, { type: 'bearer' });
            const response = await call
              .expect(401)
              .expect('Cache-Control', 'no-store');
            expect(response.body).toMatchObject({
              statusCode: 401,
              code: 'UNAUTHORIZED',
              requestId: 'temporal-rejected-request',
            });
            expect(response.headers['x-request-id']).toBe(
              'temporal-rejected-request',
            );
            expect(lookup).not.toHaveBeenCalled();
            expect(registry).not.toHaveBeenCalled();
          } finally {
            lookup.mockRestore();
            registry.mockRestore();
          }
        },
      );
    },
  );
  describe.each([
    ['name', 'village_name', 'village-names', 'VillageName'],
    ['origin', 'name_origin', 'name-origins', 'NameOrigin'],
  ] as const)('Verification concurrency: %s', (key, table, route, entity) => {
    const waitForBlocked = async (blocker: number, count: number) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const rows = await database.query(
          'WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT activity.pid FROM pg_stat_activity activity JOIN waiting parent ON parent.pid=ANY(pg_blocking_pids(activity.pid))) SELECT DISTINCT pid FROM waiting',
          [blocker],
        );
        if (rows.length >= count) return rows;
      }
      throw new Error(
        'Expected independent PostgreSQL lock waiters were not observed',
      );
    };

    it.each([false, true])(
      'serializes two HTTP decisions on the same row (identical=%s)',
      async (identical) => {
        await http();
        await database.query(
          "UPDATE app_user SET role='VERIFIER' WHERE id=$1",
          [fixture.target],
        );
        const actors = [fixture.actor, fixture.target];
        const decisions = [
          DataStatus.VERIFIED,
          identical ? DataStatus.VERIFIED : DataStatus.REJECTED,
        ];
        const ids = actors.map(
          (_actor, index) => `review-concurrent-${serial}-${index}`,
        );
        const before = (
          await database.query(
            'SELECT version::text AS version FROM ' + table + ' WHERE id=$1',
            [fixture[key]],
          )
        )[0];
        const gate = database.createQueryRunner();
        await gate.connect();
        await gate.startTransaction();
        let pending: Promise<request.Response[]> | undefined;
        try {
          const [{ pid }] = await gate.query('SELECT pg_backend_pid() AS pid');
          await gate.query(
            'SELECT id FROM ' + table + ' WHERE id=$1 FOR UPDATE',
            [fixture[key]],
          );
          pending = Promise.all(
            actors.map(async (sub, index) =>
              request(httpApp!.getHttpServer())
                .patch(`/api/v1/verification/${route}/${fixture[key]}/status`)
                .auth(await registeredToken(sub), { type: 'bearer' })
                .set('X-Request-Id', ids[index])
                .send({ status: decisions[index] })
                .then((response) => response),
            ),
          );
          const blocked = await waitForBlocked(pid, 2);
          expect(
            new Set(blocked.map((row: { pid: number }) => row.pid)).size,
          ).toBe(2);
          await gate.rollbackTransaction();
          const responses = await pending;
          expect(responses.map((response) => response.status).sort()).toEqual([
            200, 409,
          ]);
          const winner = responses.findIndex(
            (response) => response.status === 200,
          );
          responses.forEach((response, index) => {
            expect(response.headers['cache-control']).toBe('no-store');
            expect(response.headers['x-request-id']).toBe(ids[index]);
          });
          expect(responses[1 - winner].body).toMatchObject({
            statusCode: 409,
            code: 'CONFLICT',
            requestId: ids[1 - winner],
          });
          const [stored] = await database.query(
            'SELECT data_status,verified_by::text AS actor,verified_at,version::text AS version FROM ' +
              table +
              ' WHERE id=$1',
            [fixture[key]],
          );
          expect(stored.data_status).toBe(decisions[winner]);
          expect(stored.actor).toBe(actors[winner]);
          expect(BigInt(stored.version)).toBe(BigInt(before.version) + 1n);
          const logs = await database.query(
            'SELECT user_id::text AS actor,request_id,action,old_value,new_value FROM audit_log WHERE entity_type=$1 AND entity_id=$2',
            [entity, fixture[key]],
          );
          expect(logs).toHaveLength(1);
          expect(logs[0]).toMatchObject({
            actor: actors[winner],
            request_id: ids[winner],
            action:
              decisions[winner] === DataStatus.REJECTED ? 'REJECT' : 'VERIFY',
            old_value: { dataStatus: 'PENDING' },
            new_value: {
              dataStatus: decisions[winner],
              verifiedBy: actors[winner],
              verifiedAt: stored.verified_at.toISOString(),
            },
          });
        } finally {
          if (gate.isTransactionActive) await gate.rollbackTransaction();
          await gate.release();
          await pending;
        }
      },
    );

    it('rolls back an audit failure before releasing the row to a waiting valid HTTP decision', async () => {
      let release!: () => void;
      let entered!: () => void;
      const atAudit = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const permitFailure = new Promise<void>((resolve) => {
        release = resolve;
      });
      let failingPid = 0;
      let first = true;
      const controlled: AuditService = {
        async record(manager, input) {
          if (first) {
            first = false;
            [{ pid: failingPid }] = await manager.query(
              'SELECT pg_backend_pid() AS pid',
            );
            entered();
            await permitFailure;
            // Insert a real row, then a real FK failure: neither may commit.
            await audit.record(manager, input);
            return audit.record(manager, {
              ...input,
              userId: '9223372036854775807',
            });
          }
          return audit.record(manager, input);
        },
      };
      const api = await http(controlled);
      const before = (
        await database.query(
          'SELECT version::text AS version FROM ' + table + ' WHERE id=$1',
          [fixture[key]],
        )
      )[0];
      const firstId = `review-failed-${serial}`;
      const secondId = `review-recovered-${serial}`;
      const path = `/api/v1/verification/${route}/${fixture[key]}/status`;
      const failed = api
        .patch(path, { status: 'VERIFIED' }, firstId)
        .then((response) => response);
      let recovery: Promise<request.Response> | undefined;
      try {
        await atAudit;
        recovery = api
          .patch(path, { status: 'REJECTED' }, secondId)
          .then((response) => response);
        await waitForBlocked(failingPid, 1);
        release();
        const responses = await Promise.all([failed, recovery]);
        expect(responses.map((response) => response.status)).toEqual([
          409, 200,
        ]);
        const [stored] = await database.query(
          'SELECT data_status,verified_by::text AS actor,version::text AS version FROM ' +
            table +
            ' WHERE id=$1',
          [fixture[key]],
        );
        expect(stored).toMatchObject({
          data_status: 'REJECTED',
          actor: fixture.actor,
        });
        expect(BigInt(stored.version)).toBe(BigInt(before.version) + 1n);
        const logs = await database.query(
          'SELECT request_id,action,new_value FROM audit_log WHERE entity_type=$1 AND entity_id=$2',
          [entity, fixture[key]],
        );
        expect(logs).toEqual([
          {
            request_id: secondId,
            action: 'REJECT',
            new_value: expect.objectContaining({
              dataStatus: 'REJECTED',
              verifiedBy: fixture.actor,
            }),
          },
        ]);
      } finally {
        release();
        await Promise.all([failed, recovery]);
      }
    });
  });

  describe('BIGINT identity precision with the unchanged production Number parser', () => {
    const adminId = '9007199254741992';
    const viewerId = '9007199254741993';
    const generatedId = '9007199254742993';
    let password: string;
    let originalParser: ReturnType<typeof pgTypes.getTypeParser>;
    let previousSequence: { last_value: string; is_called: boolean };
    let users: UsersService;
    const email = (id: string) => `identity_${id}@example.test`;

    beforeEach(async () => {
      originalParser = pgTypes.getTypeParser(20, 'text');
      pgTypes.setTypeParser(20, (value: string) => Number(value));
      [previousSequence] = await database.query(
        'SELECT last_value::text, is_called FROM app_user_id_seq',
      );
      password = randomBytes(24).toString('hex');
      const hash = await argon2.hash(password, { type: argon2.argon2id });
      for (const [id, role] of [
        [adminId, Role.ADMIN],
        [viewerId, Role.VIEWER],
      ]) {
        await database.query(
          'INSERT INTO app_user(id,username,email,password_hash,role) VALUES($1,$2,$3,$4,$5)',
          [id, `identity_${id}`, email(id), hash, role],
        );
      }
      users = new UsersService(
        database.getRepository(AppUser),
        database,
        audit,
        new AccessSessionService(database),
      );
    });

    afterEach(async () => {
      pgTypes.setTypeParser(20, originalParser);
      await database.query(
        'DELETE FROM audit_log WHERE user_id = ANY($1::bigint[]) OR (entity_type=$2 AND entity_id = ANY($1::bigint[]))',
        [[adminId, viewerId, generatedId], 'AppUser'],
      );
      await database.query(
        'DELETE FROM auth_session WHERE user_id = ANY($1::bigint[])',
        [[adminId, viewerId, generatedId]],
      );
      await database.query(
        'DELETE FROM app_user WHERE id = ANY($1::bigint[])',
        [[adminId, viewerId, generatedId]],
      );
      if (previousSequence)
        await database.query(
          "SELECT setval('app_user_id_seq', $1::bigint, $2::boolean)",
          [previousSequence.last_value, previousSequence.is_called],
        );
    });

    it('round-trips both adjacent IDs through every user read without exposing password hashes', async () => {
      // Demonstrate the actual driver hazard; all service paths must bypass it.
      const [raw] = await database.query(
        'SELECT id FROM app_user WHERE id=$1',
        [viewerId],
      );
      expect(typeof raw.id).toBe('number');
      expect(String(raw.id)).toBe(adminId);
      for (const id of [adminId, viewerId]) {
        expect((await users.findById(id))?.id).toBe(id);
        expect((await users.findByEmail(email(id)))?.id).toBe(id);
        const loginUser = await users.findByEmailWithPassword(email(id));
        expect(loginUser?.id).toBe(id);
        expect(await argon2.verify(loginUser!.passwordHash, password)).toBe(
          true,
        );
        const publicUser = await users.findOne(id);
        expect(publicUser.id).toBe(id);
        expect(JSON.parse(JSON.stringify(publicUser))).not.toHaveProperty(
          'passwordHash',
        );
      }
      const all = await users.findAll();
      expect(
        all
          .filter((u) => [adminId, viewerId].includes(u.id))
          .map((u) => u.id)
          .sort(),
      ).toEqual([adminId, viewerId]);
      expect(
        all.every(
          (u) => !Object.hasOwn(JSON.parse(JSON.stringify(u)), 'passwordHash'),
        ),
      ).toBe(true);
    });

    it('preserves real Bearer login subjects, DB-backed RBAC, status checks and audit attribution', async () => {
      await http();
      const server = httpApp!.getHttpServer();
      const tokens: Record<string, string> = {};
      for (const id of [adminId, viewerId]) {
        const response = await request(server)
          .post('/api/v1/auth/login')
          .send({ email: email(id), password })
          .expect(200);
        expect(response.body.user.id).toBe(id);
        expect(response.body.token_type).toBe('Bearer');
        const claims = httpApp!
          .get(JwtService)
          .verify(response.body.access_token);
        expect(claims.sub).toBe(id);
        expect(claims.exp - claims.iat).toBe(900);
        tokens[id] = response.body.access_token;
      }
      const read = (id: string) =>
        request(server)
          .get(`/api/v1/users/${viewerId}`)
          .set('Authorization', 'Bearer ' + tokens[id]);
      expect((await read(adminId).expect(200)).body.id).toBe(viewerId);
      await read(viewerId).expect(403);
      const roleChange = await request(server)
        .patch(`/api/v1/users/${viewerId}/role`)
        .set('Authorization', 'Bearer ' + tokens[adminId])
        .set('X-Request-Id', 'bigint-role')
        .send({ role: Role.ADMIN })
        .expect(200);
      expect(roleChange.body.id).toBe(viewerId);
      await read(viewerId).expect(200); 
      expect((await users.findOne(adminId)).role).toBe(Role.ADMIN);
      await request(server)
        .patch(`/api/v1/users/${viewerId}/status`)
        .set('Authorization', 'Bearer ' + tokens[adminId])
        .set('X-Request-Id', 'bigint-status')
        .send({ enabled: false })
        .expect(200);
      await read(viewerId).expect(401);
      await read(adminId).expect(200);
      const events = await database.query(
        'SELECT user_id::text, entity_id::text, request_id FROM audit_log WHERE request_id IN ($1,$2) ORDER BY request_id',
        ['bigint-role', 'bigint-status'],
      );
      expect(events).toEqual([
        {
          user_id: adminId,
          entity_id: viewerId,
          request_id: roleChange.headers['x-request-id'],
        },
        { user_id: adminId, entity_id: viewerId, request_id: 'bigint-status' },
      ]);
    });

    it('preserves browser cookie login identity and prevents adjacent VIEWER from acquiring ADMIN access', async () => {
      // Explicit loopback HTTP test profile only. This is not a browser/HTTPS certification run.
      await http(audit, true);
      const server = httpApp!.getHttpServer();
      const origin = 'http://127.0.0.1:43119';
      for (const [id, status] of [
        [adminId, 200],
        [viewerId, 403],
      ] as const) {
        const bootstrap = await request(server)
          .get('/api/v1/auth/browser/csrf?purpose=login')
          .set('Origin', origin)
          .expect(200);
        const pairs = (response: request.Response) =>
          (response.headers['set-cookie'] as unknown as string[]).map(
            (c) => c.split(';')[0],
          );
        const login = await request(server)
          .post('/api/v1/auth/browser/login')
          .set('Origin', origin)
          .set('Cookie', pairs(bootstrap))
          .set('X-CSRF-Token', bootstrap.body.csrfToken)
          .send({ email: email(id), password })
          .expect(200);
        expect(login.body.user.id).toBe(id);
        expect(login.body).not.toHaveProperty('access_token');
        const cookies = pairs(login);
        const token = cookies
          .find((c) => c.startsWith('qaryati_dev_access='))!
          .split('=')[1];
        expect(httpApp!.get(JwtService).verify(token).sub).toBe(id);
        await request(server)
          .get('/api/v1/users')
          .set('Cookie', cookies)
          .set('Origin', origin)
          .expect(status);
      }
    });

    it('preserves an exact generated BIGINT user ID and CREATE audit in a real transaction', async () => {
      await database.query(
        "SELECT setval('app_user_id_seq', $1::bigint, false)",
        [generatedId],
      );
      const dto = creation();
      const created = await users.createUser(dto, adminId);
      expect(created.id).toBe(generatedId);
      expect(created).not.toHaveProperty('passwordHash');
      expect((await users.findByEmailWithPassword(dto.email))?.id).toBe(
        generatedId,
      );
      const [event] = await database.query(
        'SELECT user_id::text,entity_id::text,new_value FROM audit_log WHERE entity_type=$1 AND entity_id=$2',
        ['AppUser', generatedId],
      );
      expect(event).toMatchObject({
        user_id: adminId,
        entity_id: generatedId,
        new_value: { role: Role.VIEWER, enabled: true },
      });
    });

    it('rolls back a large generated identity and role update when audit insertion fails', async () => {
      const failing = new UsersService(
        database.getRepository(AppUser),
        database,
        {
          async record() {
            throw new Error('Synthetic audit failure');
          },
        } as AuditService,
        new AccessSessionService(database),
      );
      await database.query(
        "SELECT setval('app_user_id_seq', $1::bigint, false)",
        [generatedId],
      );
      await expect(failing.createUser(creation(), adminId)).rejects.toThrow(
        'Synthetic audit failure',
      );
      expect(
        await database.query('SELECT id::text FROM app_user WHERE id=$1', [
          generatedId,
        ]),
      ).toEqual([]);
      await expect(
        failing.updateRole(viewerId, Role.EDITOR, adminId),
      ).rejects.toThrow('Synthetic audit failure');
      expect((await users.findOne(viewerId)).role).toBe(Role.VIEWER);
      expect((await users.findOne(adminId)).role).toBe(Role.ADMIN);
    });
  });

  it.each(['login', 'role', 'name', 'origin'] as const)(
    'returns safe non-storable HTTP 415 for non-JSON browser %s without a database mutation',
    async (kind) => {
      await http(audit, true);
      const origin = 'http://127.0.0.1:43119';
      const server = httpApp!.getHttpServer();
      const beforeAudit = await auditCount();
      const beforeUser = await database.query(
        'SELECT role,enabled FROM app_user WHERE id=$1',
        [fixture.target],
      );
      const beforeName = await database.query(
        'SELECT data_status FROM village_name WHERE id=$1',
        [fixture.name],
      );
      const beforeOrigin = await database.query(
        'SELECT data_status FROM name_origin WHERE id=$1',
        [fixture.origin],
      );
      const token =
        kind === 'login'
          ? undefined
          : await registeredToken(fixture.actor, 'browser');
      const bootstrap = request(server)
        .get(
          '/api/v1/auth/browser/csrf?purpose=' +
            (kind === 'login' ? 'login' : 'session'),
        )
        .set('Origin', origin);
      if (token) bootstrap.set('Cookie', 'qaryati_dev_access=' + token);
      const csrf = await bootstrap.expect(200);
      const cookies = (csrf.headers['set-cookie'] as unknown as string[]).map(
        (cookie) => cookie.split(';')[0],
      );
      if (token) cookies.push('qaryati_dev_access=' + token);
      const path =
        kind === 'login'
          ? '/api/v1/auth/browser/login'
          : kind === 'role'
            ? `/api/v1/users/${fixture.target}/role`
            : `/api/v1/verification/${kind === 'name' ? 'village-names' : 'name-origins'}/${fixture[kind]}/status`;
      const call =
        kind === 'login'
          ? request(server).post(path)
          : request(server).patch(path);
      const id = 'unsupported-media-' + serial;
      const response = await call
        .set('Origin', origin)
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrf.body.csrfToken)
        .set('X-Request-Id', id)
        .type('form')
        .send({ synthetic: 'value' })
        .expect(415);
      expect(response.body).toEqual({
        statusCode: 415,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'JSON required',
        requestId: id,
        timestamp: expect.any(String),
        path,
      });
      expect(response.headers['x-request-id']).toBe(id);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers.pragma).toBe('no-cache');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await auditCount()).toBe(beforeAudit);
      expect(
        await database.query('SELECT role,enabled FROM app_user WHERE id=$1', [
          fixture.target,
        ]),
      ).toEqual(beforeUser);
      expect(
        await database.query(
          'SELECT data_status FROM village_name WHERE id=$1',
          [fixture.name],
        ),
      ).toEqual(beforeName);
      expect(
        await database.query(
          'SELECT data_status FROM name_origin WHERE id=$1',
          [fixture.origin],
        ),
      ).toEqual(beforeOrigin);
    },
  );

  describe('Paginated user reads on real isolated PostgreSQL', () => {
    const ids = ['9007199254744992', '9007199254744993', '10000000000000000'];
    let tag: string;
    let users: UsersService;
    beforeEach(async () => {
      tag = 'paging' + serial;
      for (let i = 0; i < ids.length; i++)
        await database.query(
          'INSERT INTO app_user(id,username,email,password_hash,role,enabled,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            ids[i],
            tag + ['%_\\literal', 'ordinary', 'emailMatch'][i],
            tag + ['one', 'two', 'needle'][i] + '@example.test',
            'synthetic-secret-hash',
            i === 0 ? 'EDITOR' : 'VIEWER',
            i !== 1,
            '2026-11-20T12:00:00Z',
          ],
        );
      users = new UsersService(
        database.getRepository(AppUser),
        database,
        audit,
        new AccessSessionService(database),
      );
    });
    afterEach(async () => {
      await database.query(
        'DELETE FROM auth_session WHERE user_id = ANY($1::bigint[])',
        [ids],
      );
      await database.query(
        'DELETE FROM app_user WHERE id = ANY($1::bigint[])',
        [ids],
      );
    });
    const page = (query: object = {}) =>
      users.findPaginated(plainToInstance(ListUsersQueryDto, query));
    it('paginates deterministic timestamp ties, keeps adjacent IDs exact and never exposes hash fields', async () => {
      const parser = pgTypes.getTypeParser(20, 'text');
      pgTypes.setTypeParser(20, (value) => Number(value));
      try {
        const first = await page({ q: tag, size: '2' }),
          second = await page({ q: tag, size: '2', page: '2' });
        expect(first.content.map((u) => u.id)).toEqual([ids[2], ids[1]]);
        expect(second.content.map((u) => u.id)).toEqual([ids[0]]);
        expect(first).toMatchObject({
          page: 1,
          size: 2,
          totalElements: 3,
          totalPages: 2,
        });
        for (const row of [...first.content, ...second.content])
          expect(Object.keys(row).sort()).toEqual(
            ['id', 'username', 'email', 'role', 'enabled', 'createdAt'].sort(),
          );
        expect(JSON.stringify(first)).not.toContain('synthetic-secret-hash');
        expect(
          (await page({ q: tag, sort: 'id,asc' })).content.map((u) => u.id),
        ).toEqual(ids);
        const legacy = await users.findAll();
        expect(Array.isArray(legacy)).toBe(true);
        expect(legacy.filter((u) => ids.includes(u.id))).toHaveLength(3);
      } finally {
        pgTypes.setTypeParser(20, parser);
      }
    });
    it('combines role/enabled/search and searches email case-insensitively', async () => {
      expect((await page({ q: tag, role: 'VIEWER' })).totalElements).toBe(2);
      expect(
        (await page({ q: tag, enabled: 'false' })).content.map((u) => u.id),
      ).toEqual([ids[1]]);
      expect(
        (
          await page({
            q: (tag + 'needle').toUpperCase(),
            role: 'VIEWER',
            enabled: 'true',
          })
        ).content.map((u) => u.id),
      ).toEqual([ids[2]]);
    });
    it('treats percent, underscore, backslash and SQL text as literal parameterized search', async () => {
      expect((await page({ q: tag + '%' })).content.map((u) => u.id)).toEqual([
        ids[0],
      ]);
      expect((await page({ q: tag + '_' })).totalElements).toBe(0);
      expect(
        (await page({ q: tag + '%_\\' })).content.map((u) => u.id),
      ).toEqual([ids[0]]);
      expect((await page({ q: "' OR 1=1 --" })).totalElements).toBe(0);
    });
    it('returns complete empty-page metadata for unmatched filters and an allowed far offset', async () => {
      expect(await page({ q: tag + 'absent' })).toMatchObject({
        content: [],
        page: 1,
        size: 20,
        totalElements: 0,
        totalPages: 0,
      });
      expect(await page({ q: tag, page: '1000001', size: '1' })).toMatchObject({
        content: [],
        page: 1000001,
        size: 1,
        totalElements: 3,
        totalPages: 3,
      });
    });
    it.each(['id', 'username', 'email', 'createdAt'])(
      'supports both allowlisted directions for %s with stable page boundaries',
      async (sort) => {
        const asc = await page({ q: tag, sort: sort + ',asc' }),
          desc = await page({ q: tag, sort: sort + ',desc' });
        expect(desc.content.map((u) => u.id)).toEqual(
          asc.content.map((u) => u.id).reverse(),
        );
      },
    );
    it('serves the static route through production guards without changing legacy Array or creating audits', async () => {
      await http();
      const server = httpApp!.getHttpServer();
      const token = await registeredToken(fixture.actor);
      const call = (query = '') =>
        request(server)
          .get('/api/v1/users/paginated' + query)
          .auth(token, { type: 'bearer' });
      const before = await auditCount();
      const response = await call('?q=' + tag + '&size=2').expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.totalElements).toBe(3);
      expect(response.body.content.map((u: { id: string }) => u.id)).toEqual([
        ids[2],
        ids[1],
      ]);
      const legacy = await request(server)
        .get('/api/v1/users')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(Array.isArray(legacy.body)).toBe(true);
      for (const query of [
        '?page=1&page=2',
        '?enabled=true&enabled=false',
        '?page[]=1',
        '?sort=id;DROP,asc',
        '?q=%20',
        '?page=1000002&size=1',
        '?page=9007199254740992',
        '?unknown=x',
        '?constructor=x',
        '?__proto__=x',
        '?toString=x',
      ]) {
        const invalid = await call(query).expect(400);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
        expect(invalid.headers['cache-control']).toBe('no-store');
      }
      await database.query("UPDATE app_user SET role='VIEWER' WHERE id=$1", [
        fixture.actor,
      ]);
      await call().expect(403);
      await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
        fixture.actor,
      ]);
      await call().expect(401);
      expect(await auditCount()).toBe(before);
    });
    it('supports browser-cookie reads and rechecks current roles and enabled status', async () => {
      await http(audit, true);
      const server = httpApp!.getHttpServer();
      const token = await registeredToken(fixture.actor, 'browser');
      const call = () =>
        request(server)
          .get('/api/v1/users/paginated?q=' + tag)
          .set('Origin', 'http://127.0.0.1:43119')
          .set('Cookie', 'qaryati_dev_access=' + token);
      const response = await call().expect(200);
      expect(response.body.totalElements).toBe(3);
      expect(response.headers['cache-control']).toBe('no-store');
      await database.query("UPDATE app_user SET role='EDITOR' WHERE id=$1", [
        fixture.actor,
      ]);
      await call().expect(403);
      await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
        fixture.actor,
      ]);
      await call().expect(401);
    });
  });

  describe.each(['bearer', 'browser'] as const)(
    '%s login credential verification on isolated PostgreSQL',
    (transport) => {
      it.each([
        'missing',
        'disabled-correct',
        'disabled-wrong',
        'enabled-wrong',
        'enabled-correct',
      ] as const)(
        'performs exactly one real Argon2 operation and preserves the HTTP contract: %s',
        async (kind) => {
          const password = randomBytes(24).toString('hex');
          const storedHash = await argon2.hash(password, {
            type: argon2.argon2id,
          });
          const enabled = !kind.startsWith('disabled');
          await database.query(
            'UPDATE app_user SET password_hash=$1,enabled=$2 WHERE id=$3',
            [storedHash, enabled, fixture.actor],
          );
          const [{ email }] = await database.query(
            'SELECT email FROM app_user WHERE id=$1',
            [fixture.actor],
          );
          await http(audit, transport === 'browser');
          const server = httpApp!.getHttpServer();
          const before = await auditCount();
          const verify = jest.spyOn(
            jest.requireActual<typeof argon2>('argon2'),
            'verify',
          );
          try {
            const inputPassword = kind.endsWith('wrong')
              ? 'synthetic-incorrect-password'
              : password;
            const inputEmail =
              kind === 'missing'
                ? 'timing_missing_' + serial + '@example.test'
                : email;
            const headers: Record<string, string | string[]> = {};
            if (transport === 'browser') {
              const origin = 'http://127.0.0.1:43119';
              const pre = await request(server)
                .get('/api/v1/auth/browser/csrf?purpose=login')
                .set('Origin', origin)
                .expect(200);
              headers.Origin = origin;
              headers.Cookie = (
                pre.headers['set-cookie'] as unknown as string[]
              ).map((c) => c.split(';')[0]);
              headers['X-CSRF-Token'] = pre.body.csrfToken;
            }
            // Finish CSRF bootstrap before creating the next Supertest request.
            const call = request(server)
              .post(
                transport === 'browser'
                  ? '/api/v1/auth/browser/login'
                  : '/api/v1/auth/login',
              )
              .set(headers);
            const id = 'login-timing-' + serial;
            const success = kind === 'enabled-correct';
            const response = await call
              .set('X-Request-Id', id)
              .send({ email: inputEmail, password: inputPassword })
              .expect(success ? 200 : 401);
            expect(verify.mock.calls.length).toBe(1);
            expect(
              verify.mock.calls[0][0] ===
                (kind === 'missing' ? DUMMY_PASSWORD_HASH : storedHash),
            ).toBe(true);
            expect(verify.mock.calls[0][1] === inputPassword).toBe(true);
            expect(response.headers['x-request-id']).toBe(id);
            expect(response.headers['cache-control']).toBe('no-store');
            expect(JSON.stringify(response.body).includes(storedHash)).toBe(
              false,
            );
            expect(
              JSON.stringify(response.body).includes(DUMMY_PASSWORD_HASH),
            ).toBe(false);
            if (success) {
              expect(response.body.user.id).toBe(fixture.actor);
              expect(response.body.expires_in).toBe(900);
              if (transport === 'bearer') {
                expect(typeof response.body.access_token === 'string').toBe(
                  true,
                );
                expect(response.headers['set-cookie']).toBeUndefined();
                const claims = httpApp!
                  .get(JwtService)
                  .verify(response.body.access_token);
                expect(claims.sub).toBe(fixture.actor);
              } else {
                expect(Object.hasOwn(response.body, 'access_token')).toBe(
                  false,
                );
                expect(response.headers['set-cookie'].length).toBe(2);
              }
            } else {
              expect(response.body.code).toBe('UNAUTHORIZED');
              expect(response.body.message).toBe('Invalid credentials');
              expect(response.body.requestId).toBe(id);
              expect(Object.hasOwn(response.body, 'access_token')).toBe(false);
              expect(response.headers['set-cookie']).toBeUndefined();
            }
            expect(await auditCount()).toBe(before);
          } finally {
            verify.mockRestore();
          }
        },
      );
    },
  );

  const mutation = (
    kind: 'role' | 'deactivate' | 'activate' | 'name' | 'origin',
  ) => {
    if (kind === 'role')
      return {
        path: `/api/v1/users/${fixture.target}/role`,
        body: { role: Role.EDITOR },
      };
    if (kind === 'deactivate' || kind === 'activate')
      return {
        path: `/api/v1/users/${fixture.target}/status`,
        body: { enabled: kind === 'activate' },
      };
    return {
      path: `/api/v1/verification/${kind === 'name' ? 'village-names' : 'name-origins'}/${fixture[kind]}/status`,
      body: { status: DataStatus.VERIFIED },
    };
  };

  const creation = (role: Role = Role.VIEWER) => ({
    username: 'http_created_' + serial,
    email: 'http_created_' + serial + '@example.test',
    password: randomBytes(24).toString('hex'),
    role,
  });
  const createdUsers = (email: string) =>
    database.query(
      'SELECT id,password_hash,role,enabled FROM app_user WHERE email=$1',
      [email],
    );

  it.each([Role.ADMIN, Role.VIEWER])(
    'creates a %s user and safe actor/request-attributed CREATE audit atomically over HTTP',
    async (role) => {
      const count = await auditCount();
      const dto = creation(role);
      const api = await http();
      const id = 'create-success-' + serial;
      const response = await api.post(dto, id).expect(201);
      expect(response.headers['x-request-id']).toBe(id);
      expect(Object.keys(response.body).sort()).toEqual(
        ['id', 'username', 'email', 'role', 'enabled', 'createdAt'].sort(),
      );
      expect(response.body).toMatchObject({
        username: dto.username,
        email: dto.email,
        role,
        enabled: true,
      });
      expect(Number.isNaN(Date.parse(response.body.createdAt))).toBe(false);
      const [saved] = await createdUsers(dto.email);
      expect(String(saved.id)).toBe(response.body.id);
      expect(saved.password_hash).toMatch(/^\$argon2id\$/);
      expect(await argon2.verify(saved.password_hash, dto.password)).toBe(true);
      const rows = await database.query(
        'SELECT user_id,entity_type,entity_id,action,old_value,new_value,request_id,created_at FROM audit_log WHERE request_id=$1',
        [id],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        user_id: fixture.actor,
        entity_type: 'AppUser',
        entity_id: response.body.id,
        action: 'CREATE',
        old_value: null,
        new_value: { role, enabled: true },
        request_id: response.headers['x-request-id'],
      });
      expect(rows[0].created_at).toBeInstanceOf(Date);
      expect(await auditCount()).toBe(count + 1);
      expect(JSON.stringify(rows)).not.toContain(dto.password);
      expect(JSON.stringify(rows)).not.toContain(saved.password_hash);
      expect(response.body).not.toHaveProperty('passwordHash');
      expect(response.body).not.toHaveProperty('password');
    },
  );

  it('removes the inserted user when its real CREATE audit INSERT fails', async () => {
    const count = await auditCount();
    const dto = creation(Role.ADMIN);
    let observedInserted = false;
    let insertedId: string | undefined;
    const failing: AuditService = {
      async record(manager, input) {
        expect(input.action).toBe(AuditAction.CREATE);
        const [inside] = await manager.query(
          'SELECT id FROM app_user WHERE email=$1',
          [dto.email],
        );
        expect(String(inside.id)).toBe(input.entityId);
        observedInserted = true;
        insertedId = input.entityId!;
        expect(requestContext.getStore()?.requestId).toBe(
          'create-failure-' + serial,
        );
        return audit.record(manager, {
          ...input,
          userId: '9223372036854775807',
        });
      },
    };
    const api = await http(failing);
    const response = await api
      .post(dto, 'create-failure-' + serial)
      .expect(409);
    expect(observedInserted).toBe(true);
    expect(response.body.requestId).toBe(response.headers['x-request-id']);
    expect(response.body.code).toBe('CONFLICT');
    expect(await createdUsers(dto.email)).toHaveLength(0);
    expect(
      await database.query('SELECT id FROM app_user WHERE id=$1', [insertedId]),
    ).toHaveLength(0);
    expect(await auditCount()).toBe(count);
  });

  it.each(['username', 'email'] as const)(
    'preserves duplicate %s conflicts without a new audit row',
    async (field) => {
      const dto = creation();
      const api = await http();
      await api.post(dto, 'create-original-' + serial).expect(201);
      const count = await auditCount();
      const duplicate = {
        ...dto,
        [field === 'username' ? 'email' : 'username']:
          'other_' + (field === 'username' ? dto.email : dto.username),
      };
      await api.post(duplicate, 'create-duplicate-' + serial).expect(409);
      expect(await auditCount()).toBe(count);
      expect(await createdUsers(dto.email)).toHaveLength(1);
    },
  );

  it('rolls back a real unique-constraint failure even when the precheck missed a concurrent duplicate', async () => {
    const dto = creation();
    const service = new UsersService(
      database.getRepository(AppUser),
      database,
      audit,
      new AccessSessionService(database),
    );
    await service.createUser(dto, fixture.actor);
    const count = await auditCount();
    // Simulate only the stale precheck; the transactional INSERT and constraint are real.
    const stalePrecheck = {
      findOne: async () => null,
    } as unknown as ReturnType<typeof database.getRepository<AppUser>>;
    const raced = new UsersService(
      stalePrecheck,
      database,
      audit,
      new AccessSessionService(database),
    );
    await expect(raced.createUser(dto, fixture.actor)).rejects.toMatchObject({
      status: 409,
    });
    expect(await createdUsers(dto.email)).toHaveLength(1);
    expect(await auditCount()).toBe(count);
  });

  it.each(['missing', 'non-admin'] as const)(
    'does not create a user or audit for %s authorization',
    async (kind) => {
      const dto = creation();
      const count = await auditCount();
      if (kind === 'non-admin')
        await database.query("UPDATE app_user SET role='VIEWER' WHERE id=$1", [
          fixture.actor,
        ]);
      const api = await http();
      if (kind === 'missing') {
        await request(httpApp!.getHttpServer())
          .post('/api/v1/users')
          .send(dto)
          .expect(401);
      } else {
        await api.post(dto, 'create-forbidden-' + serial).expect(403);
      }
      expect(await createdUsers(dto.email)).toHaveLength(0);
      expect(await auditCount()).toBe(count);
    },
  );

  it.each(['role', 'deactivate', 'activate', 'name', 'origin'] as const)(
    'correlates HTTP response with the real %s audit row without recording credentials',
    async (kind) => {
      if (kind === 'activate')
        await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
          fixture.target,
        ]);
      const api = await http();
      const input = mutation(kind);
      const id = 'http-audit-' + serial;
      const response = await api.patch(input.path, input.body, id).expect(200);
      expect(response.headers['x-request-id']).toBe(id);
      const rows = await database.query(
        'SELECT user_id,entity_type,entity_id,old_value,new_value,request_id FROM audit_log WHERE request_id=$1',
        [id],
      );
      expect(rows).toHaveLength(1);
      expect(String(rows[0].user_id)).toBe(fixture.actor);
      expect(String(rows[0].entity_id)).toBe(
        kind === 'name' || kind === 'origin' ? fixture[kind] : fixture.target,
      );
      const allowed =
        kind === 'role'
          ? ['role']
          : kind === 'deactivate' || kind === 'activate'
            ? ['enabled']
            : ['dataStatus', 'verifiedBy', 'verifiedAt'];
      expect(
        Object.keys(rows[0].old_value).every((key) => allowed.includes(key)),
      ).toBe(true);
      expect(
        Object.keys(rows[0].new_value).every((key) => allowed.includes(key)),
      ).toBe(true);
      expect(JSON.stringify(rows[0])).not.toContain('not-a-login-credential');
      expect(response.body).not.toHaveProperty('passwordHash');
    },
  );

  it.each(['role', 'deactivate', 'name', 'origin'] as const)(
    'preserves correlation and rolls back %s through HTTP when audit persistence fails',
    async (kind) => {
      const beforeUser = await user();
      const beforeName = await record('village_name', fixture.name);
      const beforeOrigin = await record('name_origin', fixture.origin);
      const count = await auditCount();
      let reached = false;
      const failing: AuditService = {
        async record(manager, input) {
          reached = true;
          expect(requestContext.getStore()?.requestId).toBe(
            'http-failure-' + serial,
          );
          return audit.record(manager, {
            ...input,
            userId: '9223372036854775807',
          });
        },
      };
      const api = await http(failing);
      const input = mutation(kind);
      const response = await api
        .patch(input.path, input.body, 'http-failure-' + serial)
        .expect(409);
      expect(reached).toBe(true);
      expect(response.headers['x-request-id']).toBe('http-failure-' + serial);
      expect(response.body.requestId).toBe(response.headers['x-request-id']);
      expect(response.body.code).toBe('CONFLICT');
      expect(await user()).toEqual(beforeUser);
      expect(await record('village_name', fixture.name)).toEqual(beforeName);
      expect(await record('name_origin', fixture.origin)).toEqual(beforeOrigin);
      expect(await auditCount()).toBe(count);
    },
  );

  it.each([undefined, 'invalid,request,id'])(
    'persists the generated response ID for a missing/invalid header (%#)',
    async (id) => {
      const api = await http();
      const input = mutation('role');
      const response = await api.patch(input.path, input.body, id).expect(200);
      const generated = response.headers['x-request-id'];
      expect(generated).toMatch(/^[0-9a-f-]{36}$/);
      const [row] = await database.query(
        'SELECT request_id FROM audit_log WHERE entity_type=$1 AND entity_id=$2',
        ['AppUser', fixture.target],
      );
      expect(row.request_id).toBe(generated);
    },
  );

  it('keeps concurrent HTTP transactions correlated with their own audit records', async () => {
    // A barrier ensures both requests enter AuditService before either continues.
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = 0;
    const overlapping: AuditService = {
      async record(manager, input) {
        if (++entered === 2) release();
        await ready;
        return audit.record(manager, input);
      },
    };
    const api = await http(overlapping);
    const role = mutation('role');
    const name = mutation('name');
    const ids = ['parallel-role-' + serial, 'parallel-name-' + serial];
    const responses = await Promise.all([
      api.patch(role.path, role.body, ids[0]).expect(200),
      api.patch(name.path, name.body, ids[1]).expect(200),
    ]);
    expect(
      responses.map((response) => response.headers['x-request-id']),
    ).toEqual(ids);
    const rows = await database.query(
      'SELECT entity_type,request_id FROM audit_log WHERE request_id=ANY($1::varchar[])',
      [ids],
    );
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        { entity_type: 'AppUser', request_id: ids[0] },
        { entity_type: 'VillageName', request_id: ids[1] },
      ]),
    );
    expect(requestContext.getStore()).toBeUndefined();
  });

  const auditCount = async () =>
    (
      await database.query('SELECT count(*)::integer AS count FROM audit_log')
    )[0].count as number;
  const user = async () =>
    (
      await database.query('SELECT role,enabled FROM app_user WHERE id=$1', [
        fixture.target,
      ])
    )[0];
  const record = async (table: string, id: string) =>
    (
      await database.query(
        'SELECT data_status,verified_by,verified_at,version,updated_at FROM ' +
          table +
          ' WHERE id=$1',
        [id],
      )
    )[0];
  // Fault injection uses the real AuditService and a real FK violation after the domain save.
  const failAudit = (
    observeSavedState: (manager: EntityManager) => Promise<void>,
  ): AuditService => ({
    async record(manager: EntityManager, input: CreateAuditLogInput) {
      await observeSavedState(manager);
      return audit.record(manager, { ...input, userId: '9223372036854775807' });
    },
  });

  it.each(['role', 'status'] as const)(
    'rolls back the user %s update when the audit INSERT fails',
    async (kind) => {
      const before = await user();
      const count = await auditCount();
      let savedBeforeAudit = false;
      const failing = failAudit(async (manager) => {
        const [inside] = await manager.query(
          'SELECT role,enabled FROM app_user WHERE id=$1',
          [fixture.target],
        );
        expect(inside).toMatchObject(
          kind === 'role' ? { role: Role.EDITOR } : { enabled: false },
        );
        savedBeforeAudit = true;
      });
      const service = new UsersService(
        database.getRepository(AppUser),
        database,
        failing,
        new AccessSessionService(database),
      );
      const update =
        kind === 'role'
          ? service.updateRole(fixture.target, Role.EDITOR, fixture.actor)
          : service.updateStatus(fixture.target, false, fixture.actor);
      await expect(update).rejects.toMatchObject({
        driverError: { code: '23503' },
      });
      expect(savedBeforeAudit).toBe(true);
      expect(await user()).toEqual(before);
      expect(await auditCount()).toBe(count);
    },
  );

  it.each([
    ['verifyVillageName', 'village_name', 'name'],
    ['verifyNameOrigin', 'name_origin', 'origin'],
  ] as const)(
    'rolls back %s status, reviewer, timestamps and version when audit INSERT fails',
    async (method, table, key) => {
      const id = fixture[key];
      const before = await record(table, id);
      const count = await auditCount();
      let savedBeforeAudit = false;
      const failing: AuditService = {
        async record(manager, input) {
          const [inside] = await manager.query(
            'SELECT data_status,verified_by,verified_at,version FROM ' +
              table +
              ' WHERE id=$1',
            [id],
          );
          expect(inside.data_status).toBe('VERIFIED');
          expect(String(inside.verified_by)).toBe(fixture.actor);
          expect(inside.verified_at).toBeInstanceOf(Date);
          expect(BigInt(inside.version)).toBe(BigInt(before.version) + 1n);
          savedBeforeAudit = true;
          return audit.record(manager, {
            ...input,
            userId: '9223372036854775807',
          });
        },
      };
      const service = new VerificationService(database, failing);
      await expect(
        service[method](id, DataStatus.VERIFIED, fixture.actor),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
      expect(savedBeforeAudit).toBe(true);
      expect(await record(table, id)).toEqual(before);
      expect(await auditCount()).toBe(count);
    },
  );

  it.each(['role', 'status'] as const)(
    'commits the user %s update together with its real audit row',
    async (kind) => {
      const count = await auditCount();
      const service = new UsersService(
        database.getRepository(AppUser),
        database,
        audit,
        new AccessSessionService(database),
      );
      if (kind === 'role')
        await service.updateRole(fixture.target, Role.EDITOR, fixture.actor);
      else await service.updateStatus(fixture.target, false, fixture.actor);
      expect(await user()).toMatchObject(
        kind === 'role' ? { role: Role.EDITOR } : { enabled: false },
      );
      expect(await auditCount()).toBe(count + 1);
      const [row] = await database.query(
        "SELECT user_id,action,new_value FROM audit_log WHERE entity_type='AppUser' AND entity_id=$1",
        [fixture.target],
      );
      expect(String(row.user_id)).toBe(fixture.actor);
      expect(row.action).toBe('UPDATE');
      expect(row.new_value).toEqual(
        kind === 'role' ? { role: Role.EDITOR } : { enabled: false },
      );
    },
  );
  it.each([
    ['verifyVillageName', 'village_name', 'name'],
    ['verifyNameOrigin', 'name_origin', 'origin'],
  ] as const)(
    'commits %s decision and real audit row together',
    async (method, table, key) => {
      const id = fixture[key];
      const count = await auditCount();
      const service = new VerificationService(database, audit);
      await service[method](id, DataStatus.REJECTED, fixture.actor);
      const saved = await record(table, id);
      expect(saved.data_status).toBe('REJECTED');
      expect(String(saved.verified_by)).toBe(fixture.actor);
      expect(await auditCount()).toBe(count + 1);
      const [row] = await database.query(
        'SELECT user_id,action,new_value FROM audit_log WHERE entity_id=$1 AND entity_type=$2',
        [id, key === 'name' ? 'VillageName' : 'NameOrigin'],
      );
      expect(String(row.user_id)).toBe(fixture.actor);
      expect(row.action).toBe('REJECT');
      expect(row.new_value).toMatchObject({
        dataStatus: 'REJECTED',
        verifiedBy: fixture.actor,
        verifiedAt: saved.verified_at.toISOString(),
      });
    },
  );
  describe('Read-only Audit Log Viewer on isolated PostgreSQL', () => {
    const insertLog = async (overrides: Record<string, unknown> = {}) => {
      const values = {
        actor: fixture.actor,
        entity: 'AppUser',
        entityId: fixture.target,
        action: 'UPDATE',
        requestId: 'audit-viewer-' + serial,
        oldValue: { role: 'VIEWER' },
        newValue: {
          role: 'EDITOR',
          enabled: true,
          password: 'synthetic-secret',
          nested: { jwt: 'synthetic-token' },
        },
        date: '2026-11-19T12:00:00Z',
        ...overrides,
      };
      const [row] = await database.query(
        'INSERT INTO audit_log(user_id,entity_type,entity_id,action,request_id,old_value,new_value,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id::text AS id',
        [
          values.actor,
          values.entity,
          values.entityId,
          values.action,
          values.requestId,
          values.oldValue,
          values.newValue,
          values.date,
        ],
      );
      return row.id as string;
    };
    it.each([
      '2026-11-20T00:00:00+16:00',
      '2026-11-20T00:00:00-16:00',
      '2026-11-20T00:00:00+23:59',
      '2026-11-20T00:00:00+02:60',
      '2026-02-29T00:00:00Z',
      '1900-02-29T00:00:00Z',
      '2026-04-31T00:00:00Z',
      '0000-01-01T00:00:00Z',
      '2026-11-20T24:00:00Z',
      '2026-11-20T12:30:60Z',
      '2026-11-20T12:30:45.1234567Z',
      '2026-11-20T12:3045Z',
      '2026-11-20T12:30:45',
      '2026-11-20',
      '2026-11-20T12:30:45+0200',
      '2026-11-20T12:30:45Z\n',
      '',
    ])(
      'returns safe HTTP 400 for either invalid date bound before Audit SQL: %j',
      async (value) => {
        const api = await http();
        const sql = jest.spyOn(
          database.getRepository(AuditLog),
          'createQueryBuilder',
        );
        try {
          for (const field of ['from', 'to']) {
            const response = await api.get({ [field]: value }).expect(400);
            expect(response.body).toMatchObject({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              requestId: response.headers['x-request-id'],
            });
            expect(response.body.message).toBe('Validation failed');
            expect(response.body.fieldErrors).toEqual(expect.any(Array));
            expect(JSON.stringify(response.body)).not.toMatch(
              /QueryFailedError|driverError|syntax error|invalid input syntax|time zone displacement/,
            );
          }
          expect(sql).not.toHaveBeenCalled();
        } finally {
          sql.mockRestore();
        }
      },
    );

    it.each([
      ['2026-01-01T00:15:00.000001+02:00', '2025-12-31T22:15:00.000001Z'],
      ['2024-03-01T00:30:00+01:00', '2024-02-29T23:30:00Z'],
      ['2026-11-20T12:30:45,123456-05:30', '2026-11-20T18:00:45.123456Z'],
      ['2026-11-20T123045Z', '2026-11-20T12:30:45Z'],
      ['2026-11-20T12:30Z', '2026-11-20T12:30:00Z'],
      ['2026-11-20T12Z', '2026-11-20T12:00:00Z'],
      ['2026-11-20T12.5Z', '2026-11-20T12:30:00Z'],
      ['2026-11-20T12:30.5Z', '2026-11-20T12:30:30Z'],
      ['2026-11-20T15:59:00+15:59', '2026-11-20T00:00:00Z'],
      ['2026-11-19T08:01:00-15:59', '2026-11-20T00:00:00Z'],
      ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00Z'],
      ['9999-12-31T23:59:59.999999Z', '9999-12-31T23:59:59.999999Z'],
    ])(
      'preserves inclusive filtering and PostgreSQL instant equality for %s',
      async (input, instant) => {
        const expectedId = await insertLog({ date: instant });
        const [comparison] = await database.query(
          'SELECT $1::timestamptz = $2::timestamptz AS equal',
          [parseAuditTimestamp(input)!.timestamp, instant],
        );
        expect(comparison.equal).toBe(true);
        const api = await http();
        const response = await api
          .get({ actorUserId: fixture.actor, from: input, to: input })
          .expect(200);
        expect(
          response.body.content.map((entry: { id: string }) => entry.id),
        ).toEqual([expectedId]);
        expect(response.body).toMatchObject({
          page: 1,
          size: 20,
          totalElements: 1,
          totalPages: 1,
        });
      },
    );

    it('keeps exact microsecond boundaries and equal instants across different UTC offsets', async () => {
      const first = await insertLog({ date: '2025-12-31T22:15:00.000001Z' });
      const second = await insertLog({ date: '2025-12-31T22:15:00.000002Z' });
      const api = await http();
      const equal = await api
        .get({
          actorUserId: fixture.actor,
          from: '2026-01-01T00:15:00.000001+02:00',
          to: '2025-12-31T17:15:00.000001-05:00',
        })
        .expect(200);
      expect(
        equal.body.content.map((entry: { id: string }) => entry.id),
      ).toEqual([first]);
      const after = await api
        .get({
          actorUserId: fixture.actor,
          from: '2025-12-31T22:15:00.000002Z',
        })
        .expect(200);
      expect(
        after.body.content.map((entry: { id: string }) => entry.id),
      ).toEqual([second]);
      const before = await api
        .get({ actorUserId: fixture.actor, to: '2025-12-31T22:15:00.000001Z' })
        .expect(200);
      expect(
        before.body.content.map((entry: { id: string }) => entry.id),
      ).toEqual([first]);
    });

    it.each([
      {
        from: '2026-11-20T00:00:00.000002Z',
        to: '2026-11-20T00:00:00.000001Z',
      },
      { from: '2026-11-20T00:00:00-02:00', to: '2026-11-20T01:00:00Z' },
    ])(
      'rejects a reversed instant range without Audit SQL: %j',
      async (bounds) => {
        const api = await http();
        const sql = jest.spyOn(
          database.getRepository(AuditLog),
          'createQueryBuilder',
        );
        try {
          const response = await api.get(bounds).expect(400);
          expect(response.body).toMatchObject({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Date range must start before it ends',
          });
          expect(sql).not.toHaveBeenCalled();
        } finally {
          sql.mockRestore();
        }
      },
    );

    it('filters all fields together and correlates request IDs without exposing stored secrets', async () => {
      const id = await insertLog();
      await insertLog({ requestId: 'other-' + serial });
      const api = await http();
      const { body } = await api
        .get({
          actorUserId: fixture.actor,
          entityType: 'AppUser',
          entityId: fixture.target,
          action: 'UPDATE',
          requestId: 'audit-viewer-' + serial,
          from: '2026-11-19T11:00:00Z',
          to: '2026-11-19T13:00:00Z',
        })
        .expect(200);
      expect(body).toMatchObject({
        page: 1,
        size: 20,
        totalElements: 1,
        totalPages: 1,
        content: [
          {
            id,
            userId: fixture.actor,
            entityId: fixture.target,
            oldValue: { role: 'VIEWER' },
            newValue: { role: 'EDITOR', enabled: true },
          },
        ],
      });
      expect(JSON.stringify(body)).not.toContain('synthetic');
      const [stored] = await database.query(
        'SELECT new_value FROM audit_log WHERE id=$1',
        [id],
      );
      expect(stored.new_value.password).toBe('synthetic-secret');
    });
    it('orders tied timestamps by numeric ID descending and paginates deterministically', async () => {
      const first = await insertLog();
      const second = await insertLog();
      const third = await insertLog();
      const api = await http();
      const a = await api
        .get({ actorUserId: fixture.actor, size: 2, page: 1 })
        .expect(200);
      const b = await api
        .get({ actorUserId: fixture.actor, size: 2, page: 2 })
        .expect(200);
      expect(a.body.content.map((row: any) => row.id)).toEqual([third, second]);
      expect(b.body.content.map((row: any) => row.id)).toEqual([first]);
      expect(a.body).toMatchObject({
        totalElements: 3,
        totalPages: 2,
        size: 2,
        page: 1,
      });
    });
    it('returns an empty page for valid nonexistent IDs', async () => {
      const api = await http();
      const { body } = await api
        .get({ entityId: '9223372036854775807', entityType: 'NoSuchEntity' })
        .expect(200);
      expect(body).toEqual({
        content: [],
        page: 1,
        size: 20,
        totalElements: 0,
        totalPages: 0,
      });
    });
    it.each([
      { actorUserId: '9223372036854775808' },
      { entityId: '9223372036854775808' },
      { from: '2026-11-20T00:00:00Z', to: '2026-11-19T00:00:00Z' },
      { size: 101 },
      { entityType: "AppUser' OR 1=1" },
    ])('rejects invalid filter %j over HTTP', async (query) => {
      const api = await http();
      await api.get(query).expect(400);
    });
    it.each([Role.EDITOR, Role.VERIFIER, Role.VIEWER])(
      'uses current PostgreSQL role %s instead of original ADMIN claim',
      async (role) => {
        const api = await http();
        await database.query('UPDATE app_user SET role=$1 WHERE id=$2', [
          role,
          fixture.actor,
        ]);
        await api.get().expect(403);
      },
    );
    it('returns 401 without JWT and for a disabled database ADMIN', async () => {
      const api = await http();
      await api.get({}, false).expect(401);
      await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
        fixture.actor,
      ]);
      await api.get().expect(401);
    });
    it('redacts unknown event types and leaves all audit rows unchanged', async () => {
      await insertLog({ entity: 'UnknownType', action: 'CREATE' });
      const before = await database.query(
        'SELECT row_to_json(audit_log) AS row FROM audit_log ORDER BY id',
      );
      const api = await http();
      const { body } = await api
        .get({ actorUserId: fixture.actor })
        .expect(200);
      expect(body.content[0]).toMatchObject({ oldValue: null, newValue: null });
      const after = await database.query(
        'SELECT row_to_json(audit_log) AS row FROM audit_log ORDER BY id',
      );
      expect(after).toEqual(before);
    });
    it('preserves exact BIGINT IDs even with the production Number parser active', async () => {
      const large = '9007199254740993';
      await database.query(
        "INSERT INTO app_user(id,username,email,password_hash,role) VALUES($1,$2,$3,'synthetic','ADMIN')",
        [large, 'large_' + serial, 'large_' + serial + '@example.test'],
      );
      await database.query(
        "INSERT INTO audit_log(id,user_id,entity_type,entity_id,action,new_value,request_id) VALUES($1,$2,'AppUser',$3,'CREATE',$4,$5)",
        [
          '9007199254740995',
          large,
          '9223372036854775807',
          { role: 'ADMIN', enabled: true },
          'large-' + serial,
        ],
      );
      const original = pgTypes.getTypeParser(20, 'text');
      pgTypes.setTypeParser(20, (value: string) => Number(value));
      try {
        const api = await http();
        const { body } = await api
          .get({ actorUserId: large, entityId: '9223372036854775807' })
          .expect(200);
        expect(body.content).toHaveLength(1);
        expect(body.content[0]).toMatchObject({
          id: '9007199254740995',
          userId: large,
          entityId: '9223372036854775807',
        });
      } finally {
        pgTypes.setTypeParser(20, original);
      }
    });
    it.each([
      'actorUserId',
      'entityType',
      'entityId',
      'action',
      'requestId',
      'from',
      'to',
    ])('independently applies the %s filter', async (field) => {
      await insertLog();
      const api = await http();
      const filters: Record<string, string> = {
        actorUserId: '9223372036854775807',
        entityType: 'AbsentType',
        entityId: '9223372036854775806',
        action: 'LOGIN_FAILED',
        requestId: 'absent-' + serial,
        from: '2026-11-20T00:00:00Z',
        to: '2026-11-18T00:00:00Z',
      };
      const { body } = await api
        .get({ requestId: 'audit-viewer-' + serial, [field]: filters[field] })
        .expect(200);
      expect(body.content).toEqual([]);
      expect(body.totalElements).toBe(0);
    });
    it('can execute inside a PostgreSQL READ ONLY transaction', async () => {
      await insertLog();
      const runner = database.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query('SET TRANSACTION READ ONLY');
        const reader = new AuditReaderService(
          runner.manager.getRepository(AuditLog),
        );
        const page = await reader.findAll(
          Object.assign(new AuditQueryDto(), { actorUserId: fixture.actor }),
        );
        expect(page.totalElements).toBe(1);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });
  });

  describe('Last enabled ADMIN invariant (owned disposable database only)', () => {
    let ids: [string, string];
    const service = (writer: AuditService = audit) =>
      new UsersService(
        database.getRepository(AppUser),
        database,
        writer,
        new AccessSessionService(database),
      );
    const logs = () =>
      database.query(
        'SELECT user_id::text AS actor,entity_id::text AS target,request_id,old_value,new_value FROM audit_log WHERE entity_type=$1 AND entity_id IN ($2,$3) ORDER BY id',
        ['AppUser', ...ids],
      );
    const administrators = () =>
      database.query(
        "SELECT id::text AS id FROM app_user WHERE role='ADMIN' AND enabled=true ORDER BY id",
      );
    beforeEach(async () => {
      // Isolated fixture setup, not an application writer. No production DB is used.
      await database.query(
        "UPDATE app_user SET enabled=false WHERE role='ADMIN'",
      );
      const first = 9007199255740992n + BigInt(serial) * 2n;
      ids = [first.toString(), (first + 1n).toString()];
      for (let n = 0; n < 2; n++)
        await database.query(
          "INSERT INTO app_user(id,username,email,password_hash,role,enabled) VALUES($1,$2,$3,$4,'ADMIN',true)",
          [
            ids[n],
            `last_admin_${serial}_${n}`,
            `last_${serial}_${n}@example.test`,
            'not-a-login-credential',
          ],
        );
      fixture.actor = ids[0];
      fixture.target = ids[1];
    });
    it.each(['role', 'status'])(
      'rejects last ADMIN removal by %s without any Audit row',
      async (kind) => {
        await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
          ids[1],
        ]);
        // Actor represents a request authorized before its own account changed.
        const change =
          kind === 'role'
            ? service().updateRole(ids[0], Role.VIEWER, ids[1])
            : service().updateStatus(ids[0], false, ids[1]);
        await expect(change).rejects.toMatchObject({ status: 409 });
        expect(await administrators()).toEqual([{ id: ids[0] }]);
        expect(await logs()).toEqual([]);
      },
    );
    it('does not count disabled ADMINs as replacements', async () => {
      await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
        ids[1],
      ]);
      await expect(
        service().updateStatus(ids[0], false, ids[1]),
      ).rejects.toMatchObject({ status: 409 });
      expect(await logs()).toHaveLength(0);
    });
    it('allows disabled ADMIN demotion and reactivation/promotion without reducing the invariant', async () => {
      await database.query('UPDATE app_user SET enabled=false WHERE id=$1', [
        ids[1],
      ]);
      await service().updateRole(ids[1], Role.VIEWER, ids[0]);
      await service().updateRole(ids[1], Role.ADMIN, ids[0]);
      await service().updateStatus(ids[1], true, ids[0]);
      expect(await administrators()).toEqual(ids.map((id) => ({ id })));
      expect(await logs()).toHaveLength(3);
    });
    it('uses READ COMMITTED and exact adjacent BIGINT identities in real transactions', async () => {
      let isolation: string | undefined;
      const writer = {
        record: async (manager: EntityManager, input: CreateAuditLogInput) => {
          isolation = (await manager.query('SHOW transaction_isolation'))[0]
            .transaction_isolation;
          return audit.record(manager, input);
        },
      } as AuditService;
      await requestContext.run({ requestId: 'last-admin-isolation' }, () =>
        service(writer).updateRole(ids[1], Role.EDITOR, ids[0]),
      );
      expect(isolation).toBe('read committed');
      expect(await administrators()).toEqual([{ id: ids[0] }]);
      expect(await logs()).toEqual([
        expect.objectContaining({
          actor: ids[0],
          target: ids[1],
          request_id: 'last-admin-isolation',
          old_value: { role: 'ADMIN' },
          new_value: { role: 'EDITOR' },
        }),
      ]);
    });
    it.each(['role', 'status'])(
      'rolls back %s and an already inserted Audit record, then releases the lock',
      async (kind) => {
        const writer = {
          record: async (
            manager: EntityManager,
            input: CreateAuditLogInput,
          ) => {
            await audit.record(manager, input);
            throw new Error('Isolated deliberate Audit failure');
          },
        } as AuditService;
        const failing =
          kind === 'role'
            ? service(writer).updateRole(ids[1], Role.EDITOR, ids[0])
            : service(writer).updateStatus(ids[1], false, ids[0]);
        await expect(failing).rejects.toThrow(
          'Isolated deliberate Audit failure',
        );
        expect(await administrators()).toEqual(ids.map((id) => ({ id })));
        expect(await logs()).toHaveLength(0);
        if (kind === 'role')
          await service().updateRole(ids[1], Role.EDITOR, ids[0]);
        else await service().updateStatus(ids[1], false, ids[0]);
        expect(await administrators()).toEqual([{ id: ids[0] }]);
        expect(await logs()).toHaveLength(1);
      },
    );
    it.each([
      ['Role/Role', 'role', 'role'],
      ['Status/Status', 'status', 'status'],
      ['Role/Status', 'role', 'status'],
    ])(
      'preserves one enabled ADMIN under concurrent HTTP %s',
      async (_label, firstKind, secondKind) => {
        await http();
        const kinds = [firstKind, secondKind],
          targets = [ids[1], ids[0]],
          tokens = await Promise.all(ids.map((id) => registeredToken(id)));
        const gate = database.createQueryRunner();
        await gate.connect();
        await gate.startTransaction('READ COMMITTED');
        let pending: Promise<request.Response[]> | undefined;
        try {
          const [{ pid }] = await gate.query('SELECT pg_backend_pid() AS pid');
          await gate.query('SELECT pg_advisory_xact_lock($1::bigint)', [
            LAST_ACTIVE_ADMIN_LOCK_KEY,
          ]);
          pending = Promise.all(
            kinds.map((kind, index) =>
              request(httpApp!.getHttpServer())
                .patch(`/api/v1/users/${targets[index]}/${kind}`)
                .auth(tokens[index], { type: 'bearer' })
                .set('X-Request-Id', `last-admin-${serial}-${index}`)
                .send(
                  kind === 'role' ? { role: Role.EDITOR } : { enabled: false },
                )
                .then((response) => response),
            ),
          );
          const deadline = Date.now() + 5000;
          let blocked: { pid: number }[] = [];
          while (Date.now() < deadline) {
            blocked = await database.query(
              'WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1::integer=ANY(pg_blocking_pids(pid)) UNION SELECT activity.pid FROM pg_stat_activity activity JOIN waiting parent ON parent.pid=ANY(pg_blocking_pids(activity.pid))) SELECT DISTINCT pid FROM waiting',
              [pid],
            );
            if (blocked.length >= 2) break;
          }
          expect(new Set(blocked.map((row) => row.pid)).size).toBe(2); // Guards already passed.
          await gate.rollbackTransaction();
          const responses = await pending;
          expect(responses.map((response) => response.status).sort()).toEqual([
            200, 409,
          ]);
          const winner = responses.findIndex(
              (response) => response.status === 200,
            ),
            loser = 1 - winner;
          const committed = await administrators();
          expect(committed).toHaveLength(1);
          expect(committed[0].id).toBe(ids[winner]);
          const auditRows = await logs();
          expect(auditRows).toHaveLength(1);
          expect(auditRows[0]).toMatchObject({
            actor: ids[winner],
            target: targets[winner],
            request_id: `last-admin-${serial}-${winner}`,
          });
          expect(auditRows[0].old_value).toEqual(
            kinds[winner] === 'role' ? { role: 'ADMIN' } : { enabled: true },
          );
          expect(auditRows[0].new_value).toEqual(
            kinds[winner] === 'role' ? { role: 'EDITOR' } : { enabled: false },
          );
          responses.forEach((response, index) => {
            expect(response.headers['cache-control']).toBe('no-store');
            expect(response.headers['x-request-id']).toBe(
              `last-admin-${serial}-${index}`,
            );
          });
          expect(responses[loser].body).toMatchObject({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'At least one enabled ADMIN account must remain',
            requestId: `last-admin-${serial}-${loser}`,
          });
          // Subsequent requests still use current DB role/status with the old token.
          await request(httpApp!.getHttpServer())
            .get('/api/v1/users')
            .auth(tokens[loser], { type: 'bearer' })
            .expect(kinds[winner] === 'role' ? 403 : 401);
          console.log(
            JSON.stringify({
              probe: 'Last active ADMIN concurrency',
              scenario: _label,
              independentWaiters: blocked.length,
              statuses: responses.map((r) => r.status),
              enabledAdmins: committed.length,
              auditRows: auditRows.length,
              preciseIds: ids,
            }),
          );
        } finally {
          if (gate.isTransactionActive) await gate.rollbackTransaction();
          if (pending) await pending.catch(() => undefined);
          await gate.release();
        }
      },
    );
  });
});
