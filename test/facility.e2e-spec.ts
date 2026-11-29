import { INestApplication, Module, NotFoundException, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BearerFixture, BearerFixtureModule, testAccount } from './bearer.fixture';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { AuditLog } from '../src/audit/entities/audit-log.entity';
import { JwtAuthGuard } from '../src/common/auth/jwt-auth.guard';
import { Role } from '../src/common/auth/role.enum';
import { RolesGuard } from '../src/common/auth/roles.guard';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { FacilityModule } from '../src/facility/facility.module';
import { Facility } from '../src/facility/entities/facility.entity';
import { UsersService } from '../src/users/users.service';
import { VillageFacade } from '../src/village/facades/village.facade';
import { VillageModule } from '../src/village/village.module';

const max = Number.MAX_SAFE_INTEGER;
const assertExists = jest.fn(async (id: number) => {
  if (![1, 2, max].includes(id)) throw new NotFoundException('Village not found');
});
@Module({ providers: [{ provide: VillageFacade, useValue: { assertExists } }], exports: [VillageFacade] })
class FixtureVillages {}

describe('Facilities API (HTTP)', () => {
  let app: INestApplication;
  let bearer: BearerFixture;
  const timestamp = '2026-01-01T00:00:00.000Z';
  const row = { id: max, villageId: max, facilityType: 'CLINIC', name: 'Health Center',
    description: 'Local workshops', createdBy: 12, createdAt: new Date(timestamp), updatedAt: new Date(timestamp), version: 0 };
  const findOneBy = jest.fn(async ({ id, villageId }) =>
    id === row.id && villageId === row.villageId ? { ...row, creator: {}, village: {} } : null);
  const fixtures = [
    { ...row, villageId: 1, id: 4, facilityType: 'CLINIC', name: 'B' },
    { ...row, villageId: 1, id: 2, facilityType: 'LIBRARY', name: 'B' },
    { ...row, villageId: 1, id: 3, facilityType: 'OTHER', name: 'C', createdAt: new Date('2026-02-01') },
    { ...row, villageId: 1, id: 1, facilityType: 'SCHOOL', name: 'A', createdAt: new Date('2025-01-01') },
    row,
  ];
  type OrderField = 'id' | 'name' | 'createdAt';
  const findAndCount = jest.fn(async (options: {
    where: { villageId: number; facilityType?: string };
    order: Partial<Record<OrderField, 'ASC' | 'DESC'>>; skip: number; take: number;
  }) => {
    const matches = fixtures.filter(item => item.villageId === options.where.villageId &&
      (!options.where.facilityType || item.facilityType === options.where.facilityType));
    matches.sort((a, b) => {
      for (const field of Object.keys(options.order) as OrderField[]) {
        const left = a[field], right = b[field];
        if (left < right) return options.order[field] === 'ASC' ? -1 : 1;
        if (left > right) return options.order[field] === 'ASC' ? 1 : -1;
      }
      return 0;
    });
    return [matches.slice(options.skip, options.skip + options.take), matches.length];
  });
  let nextFacilityId = 1;
  const facilitySave = jest.fn(async (input: Partial<Facility>) => ({
    ...input, id: nextFacilityId++, version: 0, createdAt: new Date(timestamp), updatedAt: new Date(timestamp),
  }));
  const auditSave = jest.fn();
  let stored: typeof row | null;
  const owned = ({ id, villageId }: { id: number; villageId: number }) =>
    stored?.id === id && stored.villageId === villageId ? stored : null;
  const writeRepo = {
    create: Object, save: facilitySave,
    findOne: async ({ where }: { where: { id: number; villageId: number } }) => owned(where),
    findOneByOrFail: async (where: { id: number; villageId: number }) => owned(where),
    update: async (where: typeof row, changes: Partial<typeof row>) => {
      if (!stored || !owned(where) || stored.version !== where.version) return { affected: 0 };
      stored = { ...stored, ...changes, updatedAt: new Date('2026-03-01') };
      return { affected: 1 };
    },
    delete: async (where: typeof row) => {
      if (!owned(where) || stored?.version !== where.version) return { affected: 0 };
      stored = null;
      return { affected: 1 };
    },
  };
  const manager = {
    getRepository: (entity: typeof Facility | typeof AuditLog) => {
      if (entity === Facility) return writeRepo;
      if (entity === AuditLog) return { create: Object, save: auditSave };
      throw new Error('Unexpected entity');
    },
  };
  const transaction = jest.fn((work: (m: typeof manager) => Promise<unknown>) => work(manager));
  const post = (v = '1') => request(app.getHttpServer()).post('/api/v1/villages/' + v + '/facilities');
  const list = (v = '1') => request(app.getHttpServer()).get('/api/v1/villages/' + v + '/facilities');
  const get = (v = String(max), a = String(max)) =>
    request(app.getHttpServer()).get('/api/v1/villages/' + v + '/facilities/' + a);
  const token = (role = Role.VIEWER) => 'Bearer ' + bearer.issue(role);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [FacilityModule, BearerFixtureModule],
      providers: [
        { provide: UsersService, useValue: { findById: testAccount } },
        { provide: APP_GUARD, useClass: JwtAuthGuard }, { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).overrideModule(VillageModule).useModule(FixtureVillages)
      .overrideProvider(getRepositoryToken(AuditLog)).useValue({})
      .overrideProvider(getRepositoryToken(Facility)).useValue({ findOneBy, findAndCount, manager: { transaction } }).compile();
    app = module.createNestApplication();
    const tracing = new RequestIdMiddleware();
    app.use(tracing.use.bind(tracing));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    bearer = module.get(BearerFixture);
    await app.init();
  });
  beforeEach(() => { jest.clearAllMocks(); nextFacilityId = 1; stored = { ...row }; });
  afterAll(async () => { await app?.close(); });

  it.each(Object.values(Role))('allows %s and serializes the exact response fields', async role => {
    const res = await get().set('Authorization', token(role)).expect(200);
    expect(res.body).toEqual({ ...row, createdAt: timestamp, updatedAt: timestamp });
  });

  it.each(['missing', 'invalid'])('returns 401 for %s JWT before database access', async kind => {
    const req = get();
    if (kind === 'invalid') req.set('Authorization', 'Bearer invalid');
    await req.expect(401).expect(({ body }) => expect(body.code).toBe('UNAUTHORIZED'));
    expect(assertExists).not.toHaveBeenCalled();
    expect(findOneBy).not.toHaveBeenCalled();
  });

  describe('versioned writes', () => {
    const dto = { facilityType: 'SCHOOL', name: '  School  ', version: 0 };
    const url = (v = String(max), a = String(max)) => '/api/v1/villages/' + v + '/facilities/' + a;
    const put = () => request(app.getHttpServer()).put(url());
    const del = () => request(app.getHttpServer()).delete(url());

    it.each([Role.ADMIN, Role.EDITOR])('replaces as %s and returns persisted metadata', async role => {
      const res = await put().set('Authorization', token(role)).set('X-Request-Id', 'u'.repeat(64)).send(dto).expect(200);
      expect(res.body).toEqual({ ...row, name: 'School', facilityType: 'SCHOOL', version: 1, description: null,
        createdAt: timestamp, updatedAt: new Date('2026-03-01').toISOString() });
      expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', oldValue: row,
        newValue: stored, requestId: 'u'.repeat(64), userId: role === Role.ADMIN ? '1' : '2' }));
    });
    it('clears an explicitly null description', async () => {
      await put().set('Authorization', token(Role.EDITOR)).send({ ...dto, description: null }).expect(200);
      expect(stored?.description).toBeNull();
    });
    it('keeps timestamps and history on an identical replacement but checks the version first', async () => {
      const body = { facilityType: row.facilityType, name: row.name, description: row.description, version: 0 };
      await put().set('Authorization', token(Role.EDITOR)).send(body).expect(200);
      await put().set('Authorization', token(Role.EDITOR)).send({ ...body, version: 1 }).expect(409);
      expect(stored).toEqual(row);
      expect(auditSave).not.toHaveBeenCalled();
    });
    it('allows only one of two competing replacements of the same version', async () => {
      const results = await Promise.all(['First', 'Second'].map(name =>
        put().set('Authorization', token(Role.EDITOR)).send({ ...dto, name })));
      expect(results.map(r => r.status).sort()).toEqual([200, 409]);
      expect(stored?.name).toBe(results.find(r => r.status === 200)?.body.name);
      expect(stored?.version).toBe(1);
      expect(auditSave).toHaveBeenCalledTimes(1);
    });
    it('checks the version then deletes once and returns an empty body', async () => {
      await del().query({ version: 1 }).set('Authorization', token(Role.ADMIN)).expect(409);
      expect(stored).toEqual(row);
      expect(auditSave).not.toHaveBeenCalled();
      const res = await del().query({ version: 0 }).set('Authorization', token(Role.ADMIN)).expect(204);
      expect(res.text).toBe('');
      expect(stored).toBeNull();
      expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELETE', oldValue: row,
        newValue: null, userId: '1', requestId: res.headers['x-request-id'] }));
      await del().query({ version: 0 }).set('Authorization', token(Role.ADMIN)).expect(404);
      expect(auditSave).toHaveBeenCalledTimes(1);
    });
    it.each([{}, { ...dto, version: undefined }, { ...dto, version: null }, { ...dto, version: -1 },
      { ...dto, version: 0.1 }, { ...dto, version: '0' }, { ...dto, version: max + 1 },
      { ...dto, name: '  ' }, { ...dto, name: 'a'.repeat(201) }, { ...dto, facilityType: undefined },
      { ...dto, facilityType: 'school' }, { ...dto, name: 'a\0b' }, { ...dto, description: 2 },
      { ...dto, description: 'a\0b' }, ...['id','villageId','createdBy','createdAt','updatedAt','extra']
        .map(key => ({ ...dto, [key]: 3 }))])('rejects invalid replacement %#', async body => {
      await put().set('Authorization', token(Role.ADMIN)).send(body).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });
    it.each(['', 'version=', 'version=-1', 'version=0.5', 'version=1e0', 'version=9007199254740992',
      'version=0&version=1', 'version=0&createdBy=1'])('rejects invalid DELETE query %s', async query => {
      await del().set('Authorization', token(Role.ADMIN)).query(query).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });
    it('rejects a DELETE request body', async () => {
      await del().set('Authorization', token(Role.ADMIN)).query({ version: 0 }).send({ id: max }).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });
    describe.each(['put', 'delete'] as const)('%s guard and scope', method => {
      const write = (v?: string, a?: string) => {
        const req = request(app.getHttpServer())[method](url(v, a));
        return method === 'put' ? req.send(dto) : req.query({ version: 0 });
      };
      it.each(['missing','invalid',Role.VERIFIER,Role.VIEWER,...(method === 'delete' ? [Role.EDITOR] : [])])(
        'rejects %s before reaching a transaction', async kind => {
          const req = write();
          if (kind !== 'missing') req.set('Authorization', kind === 'invalid' ? 'Bearer invalid' : token(kind as Role));
          await req.expect(kind === 'missing' || kind === 'invalid' ? 401 : 403);
          expect(assertExists).not.toHaveBeenCalled();
          expect(transaction).not.toHaveBeenCalled();
          expect(auditSave).not.toHaveBeenCalled();
        });
      it.each([['0','1',400], ['1','9007199254740992',400], ['1e0','1',400],
        ['3',String(max),404], ['2',String(max),404], [String(max),'1',404]] as const)(
        'enforces village %s and facility %s scope', async (v, a, status) => {
          await write(v,a).set('Authorization', token(Role.ADMIN)).expect(status);
          expect(stored).toEqual(row);
          expect(auditSave).not.toHaveBeenCalled();
        });
      it('replaces an oversized request ID and audits the versioned write', async () => {
        const res = await write().set('Authorization', token(Role.ADMIN)).set('X-Request-Id','x'.repeat(65)).expect(method === 'put' ? 200 : 204);
        expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
        expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({ requestId: res.headers['x-request-id'] }));
      });
    });
  });

  describe('create', () => {
    const valid = { facilityType: 'CLINIC', name: '  Health Center  ' };
    it.each([Role.ADMIN, Role.EDITOR])('creates and audits as %s', async role => {
      const res = await post().set('Authorization', token(role)).set('X-Request-Id', 'x'.repeat(64))
        .send({ ...valid, description: 'Village workshops' }).expect(201);
      expect(res.body).toEqual({ id: 1, villageId: 1, facilityType: 'CLINIC', name: 'Health Center', description: 'Village workshops',
        createdBy: role === Role.ADMIN ? 1 : 2, createdAt: timestamp, updatedAt: timestamp, version: 0 });
      expect(auditSave).toHaveBeenCalledWith({
        userId: role === Role.ADMIN ? '1' : '2', entityType: 'Facility', entityId: '1', action: 'CREATE', oldValue: null,
        newValue: { ...res.body, createdAt: new Date(timestamp), updatedAt: new Date(timestamp) }, requestId: 'x'.repeat(64),
      });
    });

    it.each(['SCHOOL', 'CLINIC', 'LIBRARY', 'COMMUNITY_CENTER', 'PARK', 'SPORTS', 'OTHER'])('accepts facilityType %s through HTTP validation', async facilityType => {
      await post().set('Authorization', token(Role.EDITOR)).send({ facilityType, name: 'School' }).expect(201)
        .expect(({ body }) => expect(body).toMatchObject({ facilityType, name: 'School', createdBy: 2, version: 0 }));
    });

    it('accepts duplicate names, omitted or null description, and the 200-character boundary', async () => {
      const name = 'a'.repeat(200);
      for (const description of [undefined, null]) {
        const res = await post().set('Authorization', token(Role.EDITOR)).send({ ...valid, name, description }).expect(201);
        expect(res.body).toMatchObject({ name, description: null, id: facilitySave.mock.calls.length });
        expect(auditSave.mock.lastCall?.[0].requestId).toBe(res.headers['x-request-id']);
      }
      expect(facilitySave).toHaveBeenCalledTimes(2);
    });

    it.each([['missing', 401], ['invalid', 401], [Role.VERIFIER, 403], [Role.VIEWER, 403]] as const)(
      'rejects %s credentials before writes', async (kind, status) => {
        const req = post();
        if (kind !== 'missing') req.set('Authorization', kind === 'invalid' ? 'Bearer invalid' : token(kind));
        await req.send(valid).expect(status);
        expect(assertExists).not.toHaveBeenCalled();
        expect(transaction).not.toHaveBeenCalled();
        expect(facilitySave).not.toHaveBeenCalled();
        expect(auditSave).not.toHaveBeenCalled();
      });

    it.each(['id','villageId','version','createdBy','createdAt','updatedAt','extra'])('rejects client field %s', async field => {
      await post().set('Authorization', token(Role.ADMIN)).send({ ...valid, [field]: 1 }).expect(400);
      expect(transaction).not.toHaveBeenCalled();
    });

    it.each([{}, { name: 'Oil' }, { facilityType: 'OTHER' }, { ...valid, facilityType: 'school' },
      { ...valid, facilityType: null }, { ...valid, name: null }, { ...valid, name: 10 },
      { ...valid, name: '  ' }, { ...valid, name: 'n'.repeat(201) }, { ...valid, name: '☀️'.repeat(101) }, { ...valid, name: 'a\0b' },
      { ...valid, description: 'a\0b' }, { ...valid, description: 1 }, { ...valid, description: {} },
      { ...valid, description: [] }])('returns structured 400 for invalid body %#', async body => {
        await post().set('Authorization', token(Role.ADMIN)).send(body).expect(400)
          .expect(({ body }) => expect(body.code).toBe('VALIDATION_ERROR'));
        expect(transaction).not.toHaveBeenCalled();
      });

    it.each([['',404], ['3',404], ['0',400], ['9007199254740993',400]] as const)(
      'rejects missing, unknown or invalid village "%s"', async (village, status) => {
        await post(village).set('Authorization', token(Role.EDITOR)).send(valid).expect(status);
        expect(transaction).not.toHaveBeenCalled();
      });
    it('audits creation using the replacement request ID', async () => {
      const res = await post().set('Authorization', token(Role.ADMIN)).set('X-Request-Id', 'x'.repeat(65)).send(valid).expect(201);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({ requestId: res.headers['x-request-id'] }));
    });
  });

  describe('list', () => {
    const ids = (content: { id: number }[]) => content.map(item => item.id);
    it.each(Object.values(Role))('allows %s and scopes the default page and total to the village', async role => {
      const { body } = await list().set('Authorization', token(role)).expect(200);
      expect(body).toMatchObject({ page: 1, size: 20, totalElements: 4, totalPages: 1 });
      expect(ids(body.content)).toEqual([1, 2, 3, 4]);
    });
    it.each(['missing', 'invalid'])('rejects %s authentication before querying', async kind => {
      const req = list();
      if (kind === 'invalid') req.set('Authorization', 'Bearer invalid');
      await req.expect(401).expect(({ body }) => expect(body.code).toBe('UNAUTHORIZED'));
      expect(assertExists).not.toHaveBeenCalled();
      expect(findAndCount).not.toHaveBeenCalled();
    });
    it.each(['SCHOOL', 'CLINIC', 'LIBRARY', 'OTHER'])('filters exactly by %s', async facilityType => {
      const { body } = await list().query({ facilityType }).set('Authorization', token()).expect(200);
      expect(body.totalElements).toBe(1);
      expect(body.content).toEqual([expect.objectContaining({ facilityType, villageId: 1 })]);
    });
    it.each([
      ['id,asc', [1,2,3,4]], ['id,desc', [4,3,2,1]],
      ['name,asc', [1,2,4,3]], ['name,desc', [3,2,4,1]],
      ['createdAt,asc', [1,2,4,3]], ['createdAt,desc', [3,2,4,1]],
    ] as const)('orders two adjacent pages by %s', async (sort, expected) => {
      const pages = await Promise.all([1, 2].map(page => list().query({ page, size: 2, sort })
        .set('Authorization', token()).expect(200)));
      expect(pages.flatMap(res => ids(res.body.content))).toEqual(expected);
      expect(pages[1].body).toMatchObject({ page: 2, size: 2, totalElements: 4, totalPages: 2 });
    });
    it.each([
      ['2', 1, 100, {}, 0], [String(max), 1, 1, { facilityType: 'OTHER' }, 0],
      ['1', 5, 1, {}, 4],
    ] as const)('returns an empty page for village %s page %i', async (v, page, size, filters, total) => {
      await list(v).query({ page, size, ...filters }).set('Authorization', token()).expect(200)
        .expect(({ body }) => expect(body).toEqual({ content: [], page, size, totalElements: total, totalPages: Math.ceil(total / size) }));
    });
    it.each(['0', '1e0', '9007199254740992'])('rejects invalid village ID %s', async id => {
      await list(id).set('Authorization', token()).expect(400);
      expect(findAndCount).not.toHaveBeenCalled();
    });
    it('returns 404 for an unknown village', async () => {
      await list('3').set('Authorization', token()).expect(404);
      expect(findAndCount).not.toHaveBeenCalled();
    });
    it.each(['page=0', 'page=-1', 'page=9007199254740992', 'page=9007199254740991&size=2',
      'page=1.0000000000000001', 'size=0', 'size=101', 'size=1e1', 'page=1&page=2',
      'facilityType=', 'facilityType=school', 'facilityType=SCHOOL&facilityType=OTHER', 'sort=createdBy,asc',
      'sort=name', 'sort=name,up', 'sort=name,asc,id', 'extra=1'])('rejects invalid query %s', async query => {
      await list().query(query).set('Authorization', token()).expect(400)
        .expect(({ body }) => expect(body.code).toBe('VALIDATION_ERROR'));
      expect(findAndCount).not.toHaveBeenCalled();
    });
  });

  describe.each(['villageId', 'facilityId'])('%s validation', field => {
    it.each(['0', '-1', 'abc', '1e0', '1.0000000000000001', '9007199254740992', '9007199254740993'])(
      'rejects %s', async value => {
        const res = await get(field === 'villageId' ? value : '1', field === 'facilityId' ? value : '1')
          .set('Authorization', token()).set('X-Request-Id', 'economic-test').expect(400);
        expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', requestId: 'economic-test' });
        expect(assertExists).not.toHaveBeenCalled();
        expect(findOneBy).not.toHaveBeenCalled();
      });
  });

  it.each([
    ['missing village', '3', String(max)], ['missing facility', String(max), '1'],
    ['facility belonging to another village', '2', String(max)],
  ])('returns 404 for %s', async (_reason, village, facility) => {
    await get(village, facility).set('Authorization', token()).expect(404)
      .expect(({ body }) => expect(body.code).toBe('RESOURCE_NOT_FOUND'));
  });
});
