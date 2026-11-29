import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BearerFixture, BearerFixtureModule } from './bearer.fixture';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { JwtAuthGuard } from '../src/common/auth/jwt-auth.guard';
import { Role } from '../src/common/auth/role.enum';
import { RolesGuard } from '../src/common/auth/roles.guard';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { DataStatus } from '../src/common/verification/data-status.enum';
import { UsersService } from '../src/users/users.service';
import { LandmarkController } from '../src/landmark/controllers/landmark.controller';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { AuditService } from '../src/audit/audit.service';
import { SourceFacade } from '../src/source/facades/source.facade';
import { VillageFacade } from '../src/village/facades/village.facade';
import { LandmarkService } from '../src/landmark/services/landmark.service';
import { Landmark } from '../src/landmark/entities/landmark.entity';

describe('Village landmark endpoints', () => {
  let app: INestApplication;
  let bearer: BearerFixture;
  const users = { findById: jest.fn() };
  const row = {
    villageId: 3, id: 8, sourceId: 2, dataStatus: DataStatus.VERIFIED, landmarkType: 'SPRING',
    name: 'Test spring', description: null, latitude: '31.123456', longitude: '35.000001',
    version: 0, createdBy: null, verifiedBy: null, createdAt: new Date(0), updatedAt: new Date(0), verifiedAt: null,
  };
  const findOneBy = jest.fn(async (where: Partial<typeof row>) =>
    Object.entries(where).every(([key, value]) => row[key as keyof typeof row] === value) ? row : null);

  const audit = { record: jest.fn() };
  const updates = { findOneBy, delete: jest.fn(), update: jest.fn(), findOneByOrFail: jest.fn() };
  const manager = {
    getRepository: () => updates,
    create: jest.fn((_target, fields) => fields),
    save: jest.fn(async fields => ({ ...fields, id: '8', version: 1, createdAt: new Date(0), updatedAt: new Date(0) })),
  };
  const transaction = jest.fn(work => work(manager));
  const findAndCount = jest.fn();
  const villages = { assertExists: async (id: number) => {
    if (![3, 4].includes(id)) throw new NotFoundException('Village not found');
  } };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [BearerFixtureModule],
      controllers: [LandmarkController],
      providers: [
        LandmarkService, { provide: getRepositoryToken(Landmark), useValue: { findOneBy, findAndCount, manager: { transaction } } },
        { provide: SourceFacade, useValue: { exists: async (id: number) => id === 2 } },
        { provide: AuditService, useValue: audit },
        { provide: VillageFacade, useValue: villages },
        { provide: UsersService, useValue: users }, { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    bearer = module.get(BearerFixture);
    app = module.createNestApplication();
    const tracing = new RequestIdMiddleware();
    app.use(tracing.use.bind(tracing));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });
  beforeEach(() => { jest.clearAllMocks(); row.dataStatus = DataStatus.VERIFIED; });
  afterAll(() => app.close());

  const payload = { name: '  Spring  ', landmarkType: 'SPRING', sourceId: 2 };
  function create(role: Role, village = '3') {
    users.findById.mockResolvedValue({ id: '1', role, enabled: true });
    return request(app.getHttpServer()).post('/api/v1/villages/' + village + '/landmarks')
      .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  it.each([Role.EDITOR, Role.ADMIN])('accepts %s and returns Location and pending metadata', async role => {
    const { body } = await create(role).set('X-Request-Id', 'landmark-create')
      .send({ ...payload, latitude: -90, longitude: 180, description: 'Sample' })
      .expect(201).expect('Location', '/api/v1/villages/3/landmarks/8');
    expect(body).toMatchObject({ name: 'Spring', id: 8, latitude: -90, longitude: 180,
      dataStatus: 'PENDING', sourceId: 2, villageId: 3, createdBy: 1, description: 'Sample' });
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({ requestId: 'landmark-create' }));
  });

  it('correlates a valid create with its generated trace ID', async () => {
    const res = await create(Role.EDITOR).set('X-Request-Id', 'x'.repeat(65)).send(payload).expect(201);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({ requestId: res.headers['x-request-id'] }));
  });

  it('accepts absent coordinates', async () => {
    const { body } = await create(Role.EDITOR).send(payload).expect(201);
    expect(body).toMatchObject({ latitude: null, longitude: null, description: null });
  });
  it.each([Role.VIEWER, Role.VERIFIER])('denies creation by %s', async role => {
    await create(role).send(payload).expect(403);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('requires a valid token, village and source', async () => {
    await request(app.getHttpServer()).post('/api/v1/villages/3/landmarks').send(payload).expect(401);
    await create(Role.EDITOR, '9007199254740992').send(payload).expect(400);
    await create(Role.EDITOR, '99').send(payload).expect(404);
    await create(Role.EDITOR).send({ ...payload, sourceId: 5 }).expect(422);
    const res = await create(Role.EDITOR).set('X-Request-Id', 'a'.repeat(65)).send({ ...payload, name: '' }).expect(400);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([{}, { ...payload, name: ' ' }, { ...payload, name: 'x'.repeat(201) },
    { ...payload, landmarkType: 'UNKNOWN' }, { ...payload, sourceId: 0 },
    { ...payload, sourceId: 2 ** 53 }, { ...payload, description: 1 },
    { ...payload, latitude: 0 }, { ...payload, latitude: null, longitude: 0 },
    { ...payload, latitude: 91, longitude: 0 }, { ...payload, latitude: 0, longitude: -181 },
    { ...payload, latitude: '1', longitude: 0 }, { ...payload, latitude: 1e-7, longitude: 0 },
    ...['id', 'villageId', 'dataStatus', 'createdBy', 'verifiedBy', 'reviewer', 'version',
      'createdAt', 'verifiedAt', 'updatedAt'].map(field => ({ ...payload, [field]: 1 })),
  ])('rejects invalid create payload %# before writes', async body => {
    await create(Role.EDITOR).send(body).expect(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  describe('DELETE', () => {
    function remove(role: Role | null = Role.ADMIN, query = '?version=0', village = '3', landmark = '8') {
      const req = request(app.getHttpServer()).delete('/api/v1/villages/' + village + '/landmarks/' + landmark + query);
      if (role === null) return req;
      users.findById.mockResolvedValue({ id: '1', role, enabled: true });
      return req.set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
    }

    it('allows ADMIN to delete once and returns an empty body', async () => {
      updates.delete.mockImplementationOnce(() => {
        findOneBy.mockResolvedValueOnce(null);
        return { affected: 1 };
      });
      await remove().set('X-Request-Id', 'delete-http').expect(204).expect('');
      await remove().expect(404);
      expect(updates.delete).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledTimes(1);
    });

    it.each([[null, 401], [Role.EDITOR, 403], [Role.VERIFIER, 403], [Role.VIEWER, 403]] as const)(
      'denies role %s with %i', async (role, status) => {
        await remove(role).expect(status);
        expect(transaction).not.toHaveBeenCalled();
      },
    );

    it.each(['0', '-1', '1.5', 'abc', '1e2', '9007199254740992'])('rejects invalid path ID %s', async id => {
      await remove(Role.ADMIN, '?version=0', id).expect(400);
      await remove(Role.ADMIN, '?version=0', '3', id).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it.each(['','?version=', '?version=-1', '?version=1.5', '?version=abc', '?version=1e2',
      '?version=9007199254740992', '?version=0&version=1', '?version=0&extra=1'])(
      'rejects invalid query %j', async query => {
        await remove(Role.ADMIN, query).expect(400);
        expect(transaction).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['99', '8', '0', 404], ['3', '99', '0', 404], ['4', '8', '1', 404],
      ['3', '8', '1', 409], ['3', '8', String(Number.MAX_SAFE_INTEGER), 409],
    ] as const)('checks village %s, landmark %s, version %s', async (village, landmark, version, status) => {
      await remove(Role.ADMIN, '?version=' + version, village, landmark).expect(status);
      expect(updates.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('PUT', () => {
    const replacement = { ...payload, version: 0 };

    function put(role: Role, village = '3', landmark = '8') {
      users.findById.mockResolvedValue({ id: '1', role, enabled: true });
      return request(app.getHttpServer()).put('/api/v1/villages/' + village + '/landmarks/' + landmark)
        .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
    }

    it.each([Role.ADMIN, Role.EDITOR])('replaces fields and audits the edit by %s', async role => {
      const after = { ...row, name: 'Spring', latitude: null, longitude: null, version: 1,
        dataStatus: DataStatus.PENDING, updatedAt: new Date(1000) };
      updates.update.mockResolvedValueOnce({ affected: 1 });
      updates.findOneByOrFail.mockResolvedValueOnce(after);
      const { body } = await put(role).set('X-Request-Id', 'put-test').send(replacement).expect(200);
      expect(body).toEqual({ ...after, createdAt: row.createdAt.toISOString(), updatedAt: after.updatedAt.toISOString() });
      expect(updates.update).toHaveBeenCalledWith({ villageId: 3, id: 8, version: 0 }, {
        name: 'Spring', landmarkType: 'SPRING', sourceId: 2, description: null, latitude: null, longitude: null,
        version: 1, dataStatus: DataStatus.PENDING, verifiedBy: null, verifiedAt: null, updatedAt: expect.any(Function),
      });
      expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({
        entityId: '8', userId: '1', requestId: 'put-test', action: 'UPDATE',
        oldValue: { ...row, latitude: 31.123456, longitude: 35.000001 }, newValue: after,
      }));
    });

    it('rejects missing and invalid tokens', async () => {
      const url = '/api/v1/villages/3/landmarks/8';
      await request(app.getHttpServer()).put(url).send(replacement).expect(401);
      await request(app.getHttpServer()).put(url).set('Authorization', 'Bearer invalid').send(replacement).expect(401);
      expect(transaction).not.toHaveBeenCalled();
    });

    it.each([Role.VIEWER, Role.VERIFIER])('denies %s', async role => {
      await put(role).send(replacement).expect(403);
      expect(transaction).not.toHaveBeenCalled();
    });

    it.each([
      payload, { version: 0 }, { ...replacement, name: ' ' }, { ...replacement, landmarkType: 'INVALID' },
      { ...replacement, sourceId: 0 }, { ...replacement, version: -1 }, { ...replacement, version: null },
      { ...replacement, version: 1.5 }, { ...replacement, version: '0' }, { ...replacement, version: 2 ** 53 },
      { ...replacement, latitude: 0 }, { ...replacement, latitude: null, longitude: 0 },
      { ...replacement, latitude: 91, longitude: 0 }, { ...replacement, latitude: 0, longitude: 0.0000001 },
      ...['id', 'villageId', 'dataStatus', 'createdBy', 'createdAt', 'updatedAt', 'verifiedAt', 'verifiedBy']
        .map(key => ({ ...replacement, [key]: 1 })),
    ])('rejects invalid replacement %# before writing', async body => {
      await put(Role.EDITOR).send(body).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('validates both IDs and the request ID', async () => {
      await put(Role.EDITOR, '0').send(replacement).expect(400);
      await put(Role.EDITOR, '3', '9007199254740992').send(replacement).expect(400);
      const res = await put(Role.EDITOR).set('X-Request-Id', 'x'.repeat(65)).send({ ...replacement, version: -1 }).expect(400);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('distinguishes missing resources, invalid citations, and version conflicts', async () => {
      await put(Role.EDITOR, '99').send(replacement).expect(404);
      await put(Role.EDITOR, '4').send(replacement).expect(404);
      await put(Role.EDITOR, '3', '99').send(replacement).expect(404);
      await put(Role.EDITOR).send({ ...replacement, sourceId: 99 }).expect(422);
      await put(Role.EDITOR).send({ ...replacement, version: 1 }).expect(409);
      expect(updates.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  function read(role: Role, village = '3', landmark = '8') {
    users.findById.mockResolvedValue({ id: '1', role, enabled: true });
    return request(app.getHttpServer()).get(`/api/v1/villages/${village}/landmarks/${landmark}`)
      .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  function list(role: Role, query = '', village = '3') {
    users.findById.mockResolvedValue({ id: '1', role, enabled: true });
    return request(app.getHttpServer()).get('/api/v1/villages/' + village + '/landmarks' + query)
      .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  it('maps a viewer page with default pagination', async () => {
    findAndCount.mockResolvedValue([[row], 1]);
    const { body } = await list(Role.VIEWER).expect(200);
    expect(body).toMatchObject({ page: 1, size: 20, totalElements: 1, totalPages: 1,
      content: [{ id: 8, latitude: 31.123456, longitude: 35.000001 }] });
    expect(findAndCount).toHaveBeenCalledWith({
      where: { villageId: 3, dataStatus: DataStatus.VERIFIED }, order: { id: 'ASC' }, skip: 0, take: 20,
    });
  });

  it('combines filters, sorting and pagination for editors', async () => {
    findAndCount.mockResolvedValue([[], 0]);
    const { body } = await list(Role.EDITOR, '?page=2&size=3&sort=name,desc&landmarkType=SPRING&dataStatus=PENDING').expect(200);
    expect(body).toEqual({ content: [], page: 2, size: 3, totalPages: 0, totalElements: 0 });
    expect(findAndCount).toHaveBeenCalledWith({ where: { villageId: 3, landmarkType: 'SPRING', dataStatus: 'PENDING' },
      order: { name: 'DESC', id: 'ASC' }, skip: 3, take: 3 });
  });

  it('returns an empty page for hidden filters and 404 for an absent village', async () => {
    const { body } = await list(Role.VIEWER, '?dataStatus=PENDING').expect(200);
    expect(body).toEqual({ content: [], page: 1, size: 20, totalElements: 0, totalPages: 0 });
    await list(Role.VIEWER, '?dataStatus=PENDING', '99').expect(404);
    expect(findAndCount).not.toHaveBeenCalled();
  });

  it.each(['page=0', 'size=101', 'size=0', 'page=1.5', 'page=9007199254740992',
    'landmarkType=BAD', 'dataStatus=BAD', 'sort=sourceId', 'sort=id,up', 'sort=id,asc,desc',
    'unexpected=1'])('rejects invalid list query %s', async query => {
    await list(Role.ADMIN, '?' + query).expect(400);
    expect(findAndCount).not.toHaveBeenCalled();
  });

  it('requires a valid village ID and authentication to list', async () => {
    await list(Role.ADMIN, '', '9007199254740992').expect(400);
    await request(app.getHttpServer()).get('/api/v1/villages/3/landmarks').expect(401);
  });

  it('returns verified metadata to a viewer', async () => {
    const { body } = await read(Role.VIEWER).expect(200);
    expect(body).toEqual({ ...row, latitude: 31.123456, longitude: 35.000001,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() });
  });
  it.each([DataStatus.PENDING, DataStatus.DISPUTED, DataStatus.REJECTED])('hides %s', async (status) => {
    row.dataStatus = status;
    const { body } = await read(Role.VIEWER).expect(404);
    expect(body.code).toBe('RESOURCE_NOT_FOUND');
  });
  it.each([Role.ADMIN, Role.EDITOR, Role.VERIFIER])('allows %s to read rejected records', async role => {
    row.dataStatus = DataStatus.REJECTED;
    await read(role).expect(200);
  });
  it('returns 404 for a different village or absent record', async () => {
    await read(Role.ADMIN, '4').expect(404);
    await read(Role.ADMIN, '3', '12').expect(404);
  });
  it.each(['0', '-1', '1.5', 'abc', '1e2', '9007199254740992'])('rejects invalid ID %s', async id => {
    await read(Role.VIEWER, id).expect(400);
    await read(Role.VIEWER, '3', id).expect(400);
    expect(findOneBy).not.toHaveBeenCalled();
  });
  it('requires a valid bearer token', async () => {
    const path = '/api/v1/villages/3/landmarks/8';
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).get(path).set('Authorization', 'Bearer invalid').expect(401);
    expect(findOneBy).not.toHaveBeenCalled();
  });
});
