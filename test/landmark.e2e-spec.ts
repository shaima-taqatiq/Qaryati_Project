import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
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
import { LandmarkService } from '../src/landmark/services/landmark.service';
import { Landmark } from '../src/landmark/entities/landmark.entity';

describe('GET village landmark', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const users = { findById: jest.fn() };
  const row = {
    villageId: 3, id: 8, sourceId: 2, dataStatus: DataStatus.VERIFIED, landmarkType: 'SPRING',
    name: 'Test spring', description: null, latitude: '31.123456', longitude: '35.000001',
    version: 0, createdBy: null, verifiedBy: null, createdAt: new Date(0), updatedAt: new Date(0), verifiedAt: null,
  };
  const findOneBy = jest.fn(async (where: Partial<typeof row>) =>
    Object.entries(where).every(([key, value]) => row[key as keyof typeof row] === value) ? row : null);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'landmark-test-only' })],
      controllers: [LandmarkController],
      providers: [
        LandmarkService, { provide: getRepositoryToken(Landmark), useValue: { findOneBy } },
        { provide: UsersService, useValue: users }, { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    jwt = module.get(JwtService);
    app = module.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });
  beforeEach(() => { jest.clearAllMocks(); row.dataStatus = DataStatus.VERIFIED; });
  afterAll(() => app.close());

  function read(role: Role, village = '3', landmark = '8') {
    users.findById.mockResolvedValue({ id: '1', role, enabled: true });
    return request(app.getHttpServer()).get(`/api/v1/villages/${village}/landmarks/${landmark}`)
      .set('Authorization', 'Bearer ' + jwt.sign({ sub: '1' }));
  }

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
