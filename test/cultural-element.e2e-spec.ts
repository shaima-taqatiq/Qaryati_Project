import { INestApplication, Module, NotFoundException, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BearerFixture, BearerFixtureModule } from './bearer.fixture';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { JwtAuthGuard } from '../src/common/auth/jwt-auth.guard';
import { Role } from '../src/common/auth/role.enum';
import { RolesGuard } from '../src/common/auth/roles.guard';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { UsersService } from '../src/users/users.service';
import { CulturalElementModule } from '../src/cultural-element/cultural-element.module';
import { CulturalElement } from '../src/cultural-element/entities/cultural-element.entity';

import { AuditModule } from '../src/audit/audit.module';
import { AuditService } from '../src/audit/audit.service';
import { SourceModule } from '../src/source/source.module';
import { SourceFacade } from '../src/source/facades/source.facade';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { VillageModule } from '../src/village/village.module';
import { VillageFacade } from '../src/village/facades/village.facade';

@Module({
  providers: [{ provide: VillageFacade, useValue: { assertExists: async (id: number) => {
    if (id !== 2) throw new NotFoundException('Village not found');
  } } }],
  exports: [VillageFacade],
})
class TestVillageModule {}

@Module({
  providers: [{ provide: SourceFacade, useValue: { exists: async (id: number) => id === 4 } }],
  exports: [SourceFacade],
})
class TestSourceModule {}

@Module({
  providers: [{ provide: AuditService, useValue: { record: jest.fn() } }],
  exports: [AuditService],
})
class TestAuditModule {}

describe('Cultural elements', () => {
  let app: INestApplication;
  let bearer: BearerFixture;
  const users = { findById: jest.fn() };
  const row = {
    id: 3, villageId: 2, sourceId: 4, name: 'Bread', category: 'FOOD', description: 'Traditional recipe',
    dataStatus: 'VERIFIED', version: 2, createdBy: 5, verifiedBy: 6,
    createdAt: new Date(0), updatedAt: new Date(1), verifiedAt: new Date(1),
  };
  const findOneBy = jest.fn(async (where: Partial<typeof row>) =>
    Object.entries(where).every(([k, v]) => row[k as keyof typeof row] === v) ? row : null);

  const updates = { findOneBy, delete: jest.fn(), update: jest.fn(), findOneByOrFail: jest.fn() };
  const manager = {
    getRepository: () => updates,
    create: jest.fn((_target, fields) => fields),
    save: jest.fn(async fields => ({ ...row, ...fields, id: '3' })),
  };
  const transaction = jest.fn(work => work(manager));
  const findAndCount = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [CulturalElementModule, BearerFixtureModule],
      providers: [
        { provide: UsersService, useValue: users },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).overrideModule(VillageModule).useModule(TestVillageModule)
      .overrideModule(SourceModule).useModule(TestSourceModule)
      .overrideModule(AuditModule).useModule(TestAuditModule)
      .overrideProvider(getRepositoryToken(CulturalElement)).useValue({ findOneBy, findAndCount, manager: { transaction } }).compile();
    bearer = module.get(BearerFixture);
    app = module.createNestApplication();
    const tracing = new RequestIdMiddleware();
    app.use(tracing.use.bind(tracing));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => { jest.clearAllMocks(); row.dataStatus = 'VERIFIED'; });

  const get = (village = '2', id = '3') =>
    request(app.getHttpServer()).get('/api/v1/villages/' + village + '/cultural-elements/' + id);
  function auth(role: Role, village?: string, id?: string) {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    return get(village, id).set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  describe('POST', () => {
    const dto = { category: 'FOOD', name: '  Bread  ', sourceId: 4 };
    function post(role: Role | null, village = '2') {
      const req = request(app.getHttpServer()).post('/api/v1/villages/' + village + '/cultural-elements');
      if (role === null) return req;
      users.findById.mockResolvedValue({ id: '1', enabled: true, role });
      return req.set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
    }

    it('correlates a valid create with its generated trace ID', async () => {
      const res = await post(Role.EDITOR).set('X-Request-Id', 'x'.repeat(65)).send(dto).expect(201);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      expect(app.get(AuditService).record).toHaveBeenCalledWith(manager, expect.objectContaining({ requestId: res.headers['x-request-id'] }));
    });

    it.each([Role.ADMIN, Role.EDITOR])('returns the pending element and Location for %s', async role => {
      const { body } = await post(role).send({ ...dto, description: null }).expect(201)
        .expect('Location', '/api/v1/villages/2/cultural-elements/3');
      expect(body).toMatchObject({ ...dto, name: 'Bread', id: 3, createdBy: 1, description: null,
        dataStatus: 'PENDING', verifiedBy: null, verifiedAt: null });
    });

    it.each([[null, 401], [Role.VIEWER, 403], [Role.VERIFIER, 403]] as const)(
      'denies role %s with %i', async (role, status) => {
        await post(role).send(dto).expect(status);
        expect(transaction).not.toHaveBeenCalled();
      });

    it.each([{}, { ...dto, category: 'OTHER_TYPE' }, { ...dto, name: '  ' }, { ...dto, sourceId: '4' },
      { ...dto, sourceId: 0 }, { ...dto, sourceId: 2 ** 53 }, { ...dto, description: 'bad\0text' },
      ...['id', 'villageId', 'status', 'dataStatus', 'createdBy', 'verifiedBy', 'verifiedAt', 'createdAt',
        'updatedAt', 'version', 'unknown'].map(field => ({ ...dto, [field]: 1 })),
    ])('rejects invalid payload %# before writing', async payload => {
      await post(Role.ADMIN).send(payload).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects invalid path IDs, oversized trace IDs and missing references', async () => {
      await post(Role.ADMIN, '9007199254740992').send(dto).expect(400);
      const res = await post(Role.ADMIN).set('X-Request-Id', 'x'.repeat(65)).send({ ...dto, name: '' }).expect(400);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
      await post(Role.ADMIN, '9').send(dto).expect(404);
      await post(Role.ADMIN).send({ ...dto, sourceId: 99 }).expect(422);
      expect(transaction).not.toHaveBeenCalled();
    });
  });

  describe('PUT', () => {
    const payload = { name: '  Weaving  ', category: 'CRAFT', sourceId: 4, version: 2 };
    function put(role: Role | null, village = '2', id = '3') {
      const req = request(app.getHttpServer()).put('/api/v1/villages/' + village + '/cultural-elements/' + id);
      if (!role) return req;
      users.findById.mockResolvedValue({ id: '1', enabled: true, role });
      return req.set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
    }

    it.each([Role.ADMIN, Role.EDITOR])('allows replacement by %s', async role => {
      const after = { ...row, ...payload, name: 'Weaving', version: 3, description: null,
        dataStatus: 'PENDING', verifiedBy: null, verifiedAt: null };
      updates.update.mockResolvedValueOnce({ affected: 1 });
      updates.findOneByOrFail.mockResolvedValueOnce(after);
      const { body } = await put(role).send({ ...payload, description: null }).expect(200);
      expect(body).toEqual(JSON.parse(JSON.stringify(after)));
      expect(updates.update).toHaveBeenCalledWith({ id: 3, villageId: 2, version: 2 }, expect.objectContaining({
        name: 'Weaving', category: 'CRAFT', description: null, version: 3,
      }));
    });

    it.each([[null, 401], [Role.VERIFIER, 403], [Role.VIEWER, 403]] as const)(
      'denies %s with %i', async (role, status) => {
        await put(role).send(payload).expect(status);
        expect(transaction).not.toHaveBeenCalled();
      });

    it.each([{}, { version: 0 }, { ...payload, version: -1 }, { ...payload, version: 2 ** 53 },
      { ...payload, name: '  ' }, { ...payload, name: 'a'.repeat(201) }, { ...payload, category: 'UNKNOWN' },
      { ...payload, name: 'bad\0text' }, { ...payload, description: 'bad\0text' }, { ...payload, sourceId: '4' },
      ...['id','villageId','createdBy','createdAt','updatedAt','verifiedBy','verifiedAt','dataStatus','unknown']
        .map(field => ({ ...payload, [field]: 1 })),
    ])('rejects invalid or managed fields %#', async input => {
      await put(Role.ADMIN).send(input).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('checks path IDs, trace ID, scope, source and version', async () => {
      await put(Role.EDITOR, '9007199254740992').send(payload).expect(400);
      await put(Role.EDITOR, '2', '0').send(payload).expect(400);
      const res = await put(Role.EDITOR).set('X-Request-Id', 'x'.repeat(65)).send({ ...payload, name: '' }).expect(400);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
      await put(Role.EDITOR, '8').send(payload).expect(404);
      await put(Role.EDITOR, '2', '99').send(payload).expect(404);
      await put(Role.EDITOR).send({ ...payload, sourceId: 99 }).expect(422);
      await put(Role.EDITOR).send({ ...payload, version: 1 }).expect(409);
      expect(updates.update).not.toHaveBeenCalled();
    });
  });

  describe('DELETE', () => {
    function remove(role: Role | null = Role.ADMIN, query = '?version=2', village = '2', id = '3') {
      const req = request(app.getHttpServer()).delete('/api/v1/villages/' + village + '/cultural-elements/' + id + query);
      if (role === null) return req;
      users.findById.mockResolvedValue({ id: '1', enabled: true, role });
      return req.set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
    }

    it('returns an empty 204 then 404 on repeat', async () => {
      updates.delete.mockImplementationOnce(() => {
        findOneBy.mockResolvedValueOnce(null);
        return { affected: 1 };
      });
      await remove().expect(204).expect('');
      await remove().expect(404);
      expect(updates.delete).toHaveBeenCalledTimes(1);
    });

    it.each([[null, 401], [Role.EDITOR, 403], [Role.VIEWER, 403], [Role.VERIFIER, 403]] as const)(
      'denies %s with %i', async (role, status) => {
        await remove(role).expect(status);
        expect(transaction).not.toHaveBeenCalled();
      });

    it.each(['','?version=', '?version=-1', '?version=1.5', '?version=1e2', '?version=9007199254740992',
      '?version=2&version=1', '?version=2&extra=1'])('rejects invalid query %j', async query => {
      await remove(Role.ADMIN, query).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('validates IDs and tracing before starting the transaction', async () => {
      await remove(Role.ADMIN, '?version=2', '0').expect(400);
      await remove(Role.ADMIN, '?version=2', '2', '9007199254740992').expect(400);
      const res = await remove(Role.ADMIN, '?version=-1').set('X-Request-Id', 'x'.repeat(65)).expect(400);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects missing villages, absent elements and stale versions', async () => {
      await remove(Role.ADMIN, '?version=2', '99').expect(404);
      await remove(Role.ADMIN, '?version=2', '2', '99').expect(404);
      await remove(Role.ADMIN, '?version=0').expect(409);
      expect(updates.delete).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    const list = (query = '', village = '2') =>
      request(app.getHttpServer()).get('/api/v1/villages/' + village + '/cultural-elements' + query);
    function authorized(query = '', village = '2', role = Role.ADMIN) {
      users.findById.mockResolvedValue({ id: '1', enabled: true, role });
      return list(query, village).set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
    }

    it.each(Object.values(Role))('returns the default page for %s', async role => {
      findAndCount.mockResolvedValueOnce([[row], 1]);
      const { body } = await authorized('', '2', role).expect(200);
      expect(body).toEqual({ content: [{ ...row, createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(), verifiedAt: row.verifiedAt.toISOString() }],
        page: 1, size: 20, totalElements: 1, totalPages: 1 });
    });

    it.each(['page=0', 'size=0', 'page=1.0', 'size=101', 'size=1e1', 'page=1&page=2',
      'size=', 'page=9007199254740992', 'page=9007199254740991&size=2', 'category=craft',
      'dataStatus=bad', 'sort=sourceId', 'sort=name,', 'sort=id,asc,', 'extra=1'])(
      'rejects malformed query %s', async query => {
        await authorized('?' + query).expect(400);
        expect(findAndCount).not.toHaveBeenCalled();
      });

    it('checks authentication, village ID and village existence', async () => {
      await list().expect(401);
      await list().set('Authorization', 'Bearer invalid').expect(401);
      await authorized('', '0').expect(400);
      await authorized('?dataStatus=PENDING', '9', Role.VIEWER).expect(404);
      expect(findAndCount).not.toHaveBeenCalled();
    });

    it('returns empty pages for hidden or unmatched filters', async () => {
      const empty = { content: [], page: 1, size: 20, totalElements: 0, totalPages: 0 };
      await authorized('?dataStatus=DISPUTED', '2', Role.VIEWER).expect(200, empty);
      expect(findAndCount).not.toHaveBeenCalled();
      findAndCount.mockResolvedValueOnce([[], 0]);
      await authorized('?category=OTHER&dataStatus=REJECTED').expect(200, empty);
    });
  });

  it.each(Object.values(Role))('returns mapped detail for %s', async role => {
    const { body } = await auth(role).expect(200);
    expect(body).toEqual({ ...row, createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(), verifiedAt: row.verifiedAt.toISOString() });
  });

  it('requires valid authentication', async () => {
    await get().expect(401);
    await get().set('Authorization', 'Bearer invalid').expect(401);
    expect(findOneBy).not.toHaveBeenCalled();
  });

  it('uses identical not-found errors for missing, wrong-village and viewer-hidden elements', async () => {
    row.dataStatus = 'PENDING';
    for (const [village, id] of [['2', '3'], ['9', '3'], ['2', '99']]) {
      const { body } = await auth(Role.VIEWER, village, id).expect(404);
      expect(body).toMatchObject({ code: 'RESOURCE_NOT_FOUND', message: 'Cultural element not found' });
    }
    await auth(Role.VERIFIER).expect(200);
  });

  it('returns validation errors for either invalid path ID', async () => {
    await auth(Role.ADMIN, '9007199254740992').expect(400);
    await auth(Role.ADMIN, '2', '0').expect(400);
    expect(findOneBy).not.toHaveBeenCalled();
  });
});
