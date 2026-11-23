
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { loginVillageTestUsers } from './village-auth.fixture';
import { assertSafeTestDatabase } from './population/helpers/test-database';

const TEST_GOVERNORATE_NAMES = [
  'E2E Test Governorate',
  'Test Governorate',
  'Second Test Governorate',
  'Third Test Governorate',
];

describe('Village API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let auth: Awaited<ReturnType<typeof loginVillageTestUsers>>;

  async function cleanTestData(): Promise<void> {
    await dataSource
      .createQueryBuilder()
      .delete()
      .from('governorate')
      .where('"name_en" IN (:...names)', {
        names: TEST_GOVERNORATE_NAMES,
      })
      .execute();
  }

  beforeAll(async () => {
    assertSafeTestDatabase(process.env.DB_DATABASE ?? '', process.env.DB_HOST ?? '');
    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

    app = moduleFixture.createNestApplication();

    await app.init();

    dataSource = app.get(DataSource);
    auth = await loginVillageTestUsers(app);
    await cleanTestData();
  });

  afterAll(async () => {
    try {
      await cleanTestData();
    } finally {
      try {
        await auth?.cleanup();
      } finally {
        await app?.close();
      }
    }
  });

  it('should return 16 governorates', async () => {
    const response = await request(app.getHttpServer())
      .get('/governorates')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(200);

    expect(response.body).toHaveLength(16);
  });

  it('should return a governorate by id', async () => {
    const response = await request(app.getHttpServer())
      .get('/governorates/4')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(200);

    expect(response.body.id).toBe(4);
  });

  it('should allow ADMIN to create a governorate', async () => {
    await request(app.getHttpServer())
      .post('/governorates')
      .set('Authorization', auth.bearer.ADMIN)
      .send({
        nameAr: 'محافظة اختبار E2E',
        nameEn: 'E2E Test Governorate',
      })
      .expect(201);
  });

  it('should forbid EDITOR from creating a governorate', async () => {
    await request(app.getHttpServer())
      .post('/governorates')
      .set('Authorization', auth.bearer.EDITOR)
      .send({
        nameAr: 'محافظة ثانية',
        nameEn: 'Second Test Governorate',
      })
      .expect(403);
  });

  it('should reject a create request without a role', async () => {
    await request(app.getHttpServer())
      .post('/governorates')
      .send({
        nameAr: 'محافظة ثالثة',
        nameEn: 'Third Test Governorate',
      })
      .expect(401);
  });
});