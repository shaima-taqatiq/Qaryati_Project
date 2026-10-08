
import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { RolesGuard } from '../src/common/auth/roles.guard';

const TEST_GOVERNORATE_NAMES = [
  'E2E Test Governorate',
  'Test Governorate',
  'Second Test Governorate',
  'Third Test Governorate',
];

describe('Village API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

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
    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalGuards(new RolesGuard(app.get(Reflector)));

    await app.init();

    dataSource = app.get(DataSource);
    await cleanTestData();
  });

  afterAll(async () => {
    try {
      await cleanTestData();
    } finally {
      await app.close();
    }
  });

  it('should return 16 governorates', async () => {
    const response = await request(app.getHttpServer())
      .get('/governorates')
      .expect(200);

    expect(response.body).toHaveLength(16);
  });

  it('should return a governorate by id', async () => {
    const response = await request(app.getHttpServer())
      .get('/governorates/4')
      .expect(200);

    expect(response.body.id).toBe(4);
  });

  it('should allow ADMIN to create a governorate', async () => {
    await request(app.getHttpServer())
      .post('/governorates')
      .set('x-role', 'ADMIN')
      .send({
        nameAr: 'محافظة اختبار E2E',
        nameEn: 'E2E Test Governorate',
      })
      .expect(201);
  });

  it('should forbid EDITOR from creating a governorate', async () => {
    await request(app.getHttpServer())
      .post('/governorates')
      .set('x-role', 'EDITOR')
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