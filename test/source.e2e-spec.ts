import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BearerFixture, BearerFixtureModule } from './bearer.fixture';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { JwtAuthGuard } from '../src/common/auth/jwt-auth.guard';
import { Role } from '../src/common/auth/role.enum';
import { RolesGuard } from '../src/common/auth/roles.guard';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { SourceController } from '../src/source/controllers/source.controller';
import { Source } from '../src/source/entities/source.entity';
import { SourceService } from '../src/source/services/source.service';
import { UsersService } from '../src/users/users.service';
import { AuditService } from '../src/audit/audit.service';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';

describe('Sources endpoints', () => {
  let app: INestApplication;
  let bearer: BearerFixture;
  const updates = { findOneBy: jest.fn(), update: jest.fn(), findOneByOrFail: jest.fn() };
  const manager = {
    getRepository: () => updates,
    create: jest.fn((_entity, fields) => fields),
    save: jest.fn(async (fields) => ({
      ...fields, id: '9', version: 1, createdAt: new Date(0), updatedAt: new Date(0),
    })),
  };
  const repository = {
    findOneBy: jest.fn(), findAndCount: jest.fn(),
    manager: { transaction: jest.fn((work) => work(manager)) },
  };
  const users = { findById: jest.fn() };
  const audit = { record: jest.fn() };
  const path = '/api/v1/sources/';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [BearerFixtureModule],
      controllers: [SourceController],
      providers: [
        SourceService,
        { provide: AuditService, useValue: audit },
        { provide: getRepositoryToken(Source), useValue: repository },
        { provide: UsersService, useValue: users },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    bearer = module.get(BearerFixture);
    app = module.createNestApplication();
    const tracing = new RequestIdMiddleware();
    app.use(tracing.use.bind(tracing));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({
      transform: true, whitelist: true, forbidNonWhitelisted: true,
    }));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    users.findById.mockResolvedValue({ id: '1', enabled: true, role: Role.VIEWER });
  });

  afterAll(async () => app.close());

  const book = { title: '  Local archive  ', sourceType: 'BOOK' };
  function postAs(role: Role) {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    return request(app.getHttpServer()).post(path)
      .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  it.each([Role.ADMIN, Role.EDITOR])('allows %s to create a source', async (role) => {
    const response = await postAs(role).send(book).expect(201).expect('Location', path + '9');
    expect(typeof response.body.id).toBe('number');
    expect(response.body).toEqual({
      id: 9, version: 1, title: 'Local archive', sourceType: 'BOOK',
      author: null, publisher: null, publicationYear: null, url: null,
      createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(),
    });
  });

  it.each([Role.VIEWER, Role.VERIFIER])('forbids creation by %s', async (role) => {
    await postAs(role).send(book).expect(403);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it('traces and audits a 64-character request ID', async () => {
    const id = 'a'.repeat(64);
    await postAs(Role.EDITOR).set('X-Request-Id', id).send(book)
      .expect(201).expect('X-Request-Id', id);
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({ requestId: id }));
  });

  it('replaces a 65-character request ID in the response and CREATE audit', async () => {
    const res = await postAs(Role.EDITOR).set('X-Request-Id', 'a'.repeat(65)).send(book).expect(201);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({ requestId: res.headers['x-request-id'] }));
  });

  it('requires authentication for creation', async () => {
    await request(app.getHttpServer()).post(path).send(book).expect(401);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it.each([
    {}, { ...book, title: ' ' }, { ...book, title: 'x'.repeat(301) },
    { ...book, sourceType: 'UNKNOWN' }, { ...book, author: 'x'.repeat(201) },
    { ...book, publisher: 7 }, { ...book, publicationYear: 999 },
    { ...book, publicationYear: 2101 }, { ...book, publicationYear: 2000.5 },
    { ...book, url: 'ftp://example.org' }, { ...book, createdBy: '2' },
  ])('rejects invalid create payload %#', async (body) => {
    await postAs(Role.EDITOR).send(body).expect(400);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  function read(id: string, role = Role.VIEWER) {
    return request(app.getHttpServer()).get(path + id)
      .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  function putAs(role: Role, id = '9') {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    return request(app.getHttpServer()).put(path + id)
      .set('Authorization', 'Bearer ' + bearer.issue(role, '1'));
  }

  const replacement = { ...book, version: 0 };
  it.each([Role.ADMIN, Role.EDITOR])('allows %s to replace a source', async (role) => {
    updates.findOneBy.mockResolvedValue({ id: 9, version: 0 });
    updates.update.mockResolvedValue({ affected: 1 });
    updates.findOneByOrFail.mockResolvedValue({ id: 9, title: 'Local archive', version: 1 });
    const response = await putAs(role).set('X-Request-Id', 'source-edit').send(replacement).expect(200);
    expect(response.body).toMatchObject({ id: 9, title: 'Local archive', version: 1 });
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({ requestId: 'source-edit' }));
  });

  it.each([Role.VIEWER, Role.VERIFIER])('denies updates by %s', async (role) => {
    await putAs(role).send(replacement).expect(403);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it('requires authentication for updates', async () => {
    await request(app.getHttpServer()).put(path + '9').send(replacement).expect(401);
  });

  it.each([book, { version: 0 }, { ...replacement, id: 3 }, { ...replacement, createdBy: '4' },
    { ...replacement, version: null }, { ...replacement, version: '0' }, { ...replacement, version: -1 },
    { ...replacement, version: 0.5 }, { ...replacement, version: 2 ** 53 },
    { ...replacement, publicationYear: 2222 }])('rejects invalid update %#', async (body) => {
    await putAs(Role.EDITOR).send(body).expect(400);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it('validates the path and request ID before updating', async () => {
    await putAs(Role.EDITOR, '9007199254740992').send(replacement).expect(400);
    const res = await putAs(Role.EDITOR).set('X-Request-Id', 'a'.repeat(65)).send({ ...replacement, version: -1 }).expect(400);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it('distinguishes a missing source from a stale replacement', async () => {
    updates.findOneBy.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 9, version: 1 });
    await putAs(Role.EDITOR).send(replacement).expect(404);
    await putAs(Role.EDITOR).send(replacement).expect(409);
    expect(updates.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each(Object.values(Role))('allows %s to list sources with default pagination', async (role) => {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    repository.findAndCount.mockResolvedValue([[], 0]);
    const response = await read('', role).expect(200);
    expect(response.body).toEqual({ content: [], page: 1, size: 20, totalElements: 0, totalPages: 0 });
    expect(repository.findAndCount).toHaveBeenCalledWith({
      where: {}, order: { id: 'ASC' }, skip: 0, take: 20,
    });
  });

  it('rejects a signed bearer when its session is no longer active', async () => {
    const token = bearer.issue(Role.VIEWER, '1');
    bearer.revoke(token);
    await request(app.getHttpServer()).get(path).set('Authorization', 'Bearer ' + token).expect(401);
    expect(repository.findAndCount).not.toHaveBeenCalled();
  });

  it('requires authentication to list sources', async () => {
    await request(app.getHttpServer()).get(path).expect(401);
    expect(repository.findAndCount).not.toHaveBeenCalled();
  });

  it.each(['page=0', 'size=101', 'sourceType=UNKNOWN', 'sort=author', 'sort=id,up',
    'sort=id,asc,extra', 'unknown=1'])('rejects invalid list query %s', async (query) => {
    const response = await read('').query(query).expect(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(repository.findAndCount).not.toHaveBeenCalled();
  });

  it.each(Object.values(Role))('allows %s to read metadata', async (role) => {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    repository.findOneBy.mockResolvedValue({ id: 7, title: 'Archive', author: null });
    const response = await read('7', role).expect(200);
    expect(response.body).toMatchObject({ id: 7, title: 'Archive', author: null });
  });

  it.each(['0', '-1', 'abc', '1.1', '1e2', '9007199254740992'])('rejects ID %s', async (id) => {
    const response = await read(id).expect(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(repository.findOneBy).not.toHaveBeenCalled();
  });

  it('returns the shared missing-resource error', async () => {
    repository.findOneBy.mockResolvedValue(null);
    const response = await read('9007199254740991').expect(404);
    expect(response.body.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('requires a valid bearer token', async () => {
    await request(app.getHttpServer()).get(path + '7').expect(401);
    await request(app.getHttpServer()).get(path + '7')
      .set('Authorization', 'Bearer invalid').expect(401);
    expect(repository.findOneBy).not.toHaveBeenCalled();
  });
});
