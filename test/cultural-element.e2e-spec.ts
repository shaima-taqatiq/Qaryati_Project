import { INestApplication, Module, NotFoundException, ValidationPipe } from '@nestjs/common';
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

import { VillageModule } from '../src/village/village.module';
import { VillageFacade } from '../src/village/facades/village.facade';

@Module({
  providers: [{ provide: VillageFacade, useValue: { assertExists: async (id: number) => {
    if (id !== 2) throw new NotFoundException('Village not found');
  } } }],
  exports: [VillageFacade],
})
class TestVillageModule {}

describe('GET cultural elements', () => {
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

  const findAndCount = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [CulturalElementModule, JwtModule.register({ secret: 'cultural-element-test-only' })],
      providers: [
        { provide: UsersService, useValue: users },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).overrideModule(VillageModule).useModule(TestVillageModule)
      .overrideProvider(getRepositoryToken(CulturalElement)).useValue({ findOneBy, findAndCount }).compile();
    jwt = module.get(JwtService);
    app = module.createNestApplication();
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
    return get(village, id).set('Authorization', 'Bearer ' + jwt.sign({ sub: '1' }));
  }

  describe('list', () => {
    const list = (query = '', village = '2') =>
      request(app.getHttpServer()).get('/api/v1/villages/' + village + '/cultural-elements' + query);
    function authorized(query = '', village = '2', role = Role.ADMIN) {
      users.findById.mockResolvedValue({ id: '1', enabled: true, role });
      return list(query, village).set('Authorization', 'Bearer ' + jwt.sign({ sub: '1' }));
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
