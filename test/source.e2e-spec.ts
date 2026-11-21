import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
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

describe('Sources read endpoints', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const repository = { findOneBy: jest.fn(), findAndCount: jest.fn() };
  const users = { findById: jest.fn() };
  const path = '/api/v1/sources/';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'sources-http-test-only' })],
      controllers: [SourceController],
      providers: [
        SourceService,
        { provide: getRepositoryToken(Source), useValue: repository },
        { provide: UsersService, useValue: users },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    jwt = module.get(JwtService);
    app = module.createNestApplication();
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

  function read(id: string) {
    return request(app.getHttpServer()).get(path + id)
      .set('Authorization', 'Bearer ' + jwt.sign({ sub: '1' }));
  }

  it.each(Object.values(Role))('allows %s to list sources with default pagination', async (role) => {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    repository.findAndCount.mockResolvedValue([[], 0]);
    const response = await read('').expect(200);
    expect(response.body).toEqual({ content: [], page: 1, size: 20, totalElements: 0, totalPages: 0 });
    expect(repository.findAndCount).toHaveBeenCalledWith({
      where: {}, order: { id: 'ASC' }, skip: 0, take: 20,
    });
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
    const response = await read('7').expect(200);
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
