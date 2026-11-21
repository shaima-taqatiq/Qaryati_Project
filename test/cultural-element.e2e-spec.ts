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
import { UsersService } from '../src/users/users.service';
import { CulturalElementModule } from '../src/cultural-element/cultural-element.module';
import { CulturalElement } from '../src/cultural-element/entities/cultural-element.entity';

describe('GET cultural element detail', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const users = { findById: jest.fn() };
  const row = {
    id: 3, villageId: 2, sourceId: 4, name: 'Bread', category: 'FOOD', description: 'Traditional recipe',
    dataStatus: 'VERIFIED', version: 2, createdBy: 5, verifiedBy: 6,
    createdAt: new Date(0), updatedAt: new Date(1), verifiedAt: new Date(1),
  };
  const findOneBy = jest.fn(async (where: Partial<typeof row>) =>
    Object.entries(where).every(([k, v]) => row[k as keyof typeof row] === v) ? row : null);

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [CulturalElementModule, JwtModule.register({ secret: 'cultural-element-test-only' })],
      providers: [
        { provide: UsersService, useValue: users },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).overrideProvider(getRepositoryToken(CulturalElement)).useValue({ findOneBy }).compile();
    jwt = module.get(JwtService);
    app = module.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => { jest.clearAllMocks(); row.dataStatus = 'VERIFIED'; });

  const get = (village = '2', id = '3') =>
    request(app.getHttpServer()).get('/api/v1/villages/' + village + '/cultural-elements/' + id);
  function auth(role: Role, village?: string, id?: string) {
    users.findById.mockResolvedValue({ id: '1', enabled: true, role });
    return get(village, id).set('Authorization', 'Bearer ' + jwt.sign({ sub: '1' }));
  }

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
