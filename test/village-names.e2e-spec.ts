
import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { loginVillageTestUsers } from './village-auth.fixture';
import { assertSafeTestDatabase } from './population/helpers/test-database';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { ErrorCode } from '../src/common/errors/error-code';

describe('Village Names and Name Origins API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let auth: Awaited<ReturnType<typeof loginVillageTestUsers>>;

  const villageSlug = 'e2e-village-names-test';
  const sourceTitle = 'e2e-source-village-names-test';

  async function cleanTestData(): Promise<void> {
    await dataSource.query(
      'DELETE FROM village WHERE slug LIKE $1',
      ['e2e-village-names-%'],
    );

    await dataSource.query(
      'DELETE FROM source WHERE title LIKE $1',
      ['e2e-source-village-names-%'],
    );
  }

  async function createFixtures(): Promise<{
    villageId: number;
    sourceId: number;
  }> {
    const villageResponse = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send({
        slug: villageSlug,
        nameAr: 'قرية اختبار الأسماء',
        nameEn: 'Names Test Village',
        governorateId: 4,
      })
      .expect(201);

    const sourceRows = await dataSource.query(
      `INSERT INTO source (title, source_type)
       VALUES ($1, $2)
       RETURNING id`,
      [sourceTitle, 'OTHER'],
    );

    return {
      villageId: Number(villageResponse.body.id),
      sourceId: Number(sourceRows[0].id),
    };
  }

  beforeAll(async () => {
    assertSafeTestDatabase(process.env.DB_DATABASE ?? '', process.env.DB_HOST ?? '');
    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

    app = moduleFixture.createNestApplication();

    app.useGlobalFilters(new HttpExceptionFilter());

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: (errors) => {
          const fieldErrors = errors.map((error) => ({
            field: error.property,
            message: Object.values(error.constraints ?? {}).join(', '),
          }));

          return new BadRequestException({
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Validation failed',
            fieldErrors,
          });
        },
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);
    auth = await loginVillageTestUsers(app);
    await cleanTestData();
  });

  beforeEach(async () => {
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

  describe('Village names', () => {
    it('creates a village name with PENDING status', async () => {
      const { villageId, sourceId } = await createFixtures();

      const response = await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Test Historical Name',
          nameType: 'HISTORICAL',
          sourceId,
        })
        .expect(201);

      expect(response.body.name).toBe('Test Historical Name');
      expect(response.body.nameType).toBe('HISTORICAL');
      expect(response.body.dataStatus).toBe('PENDING');
    });

    it('lists village names', async () => {
      const { villageId, sourceId } = await createFixtures();

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Listed Test Name',
          nameType: 'SPELLING',
          sourceId,
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.VIEWER)
        .expect(200);

      expect(response.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Listed Test Name' }),
        ]),
      );
    });

    it('rejects creation by VIEWER', async () => {
      const { villageId, sourceId } = await createFixtures();

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.VIEWER)
        .send({
          name: 'Unauthorized Name',
          nameType: 'SPELLING',
          sourceId,
        })
        .expect(403);
    });

    it('rejects creation without a role', async () => {
      const { villageId, sourceId } = await createFixtures();

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .send({
          name: 'Missing Role Name',
          nameType: 'SPELLING',
          sourceId,
        })
        .expect(401);
    });

    it('rejects an invalid period', async () => {
      const { villageId, sourceId } = await createFixtures();

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Invalid Period Name',
          nameType: 'HISTORICAL',
          periodFrom: 2000,
          periodTo: 1000,
          sourceId,
        })
        .expect(422);
    });

    it('rejects a duplicate name and type', async () => {
      const { villageId, sourceId } = await createFixtures();
      const body = {
        name: 'Duplicate Test Name',
        nameType: 'SPELLING',
        sourceId,
      };

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send(body)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send(body)
        .expect(409);
    });

    it('updates a name and increments its version', async () => {
      const { villageId, sourceId } = await createFixtures();

      const created = await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Name Before Update',
          nameType: 'SPELLING',
          sourceId,
        })
        .expect(201);

      const updated = await request(app.getHttpServer())
        .put(
          `/api/v1/villages/${villageId}/names/${created.body.id}`,
        )
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Name After Update',
          version: Number(created.body.version),
        })
        .expect(200);

      expect(updated.body.name).toBe('Name After Update');
      expect(Number(updated.body.version)).toBeGreaterThan(
        Number(created.body.version),
      );
    });

    it('rejects an update with a stale version', async () => {
      const { villageId, sourceId } = await createFixtures();

      const created = await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Version Test Name',
          nameType: 'SPELLING',
          sourceId,
        })
        .expect(201);

      const updateBody = {
        name: 'Updated Version Test Name',
        version: Number(created.body.version),
      };

      await request(app.getHttpServer())
        .put(
          `/api/v1/villages/${villageId}/names/${created.body.id}`,
        )
        .set('Authorization', auth.bearer.EDITOR)
        .send(updateBody)
        .expect(200);

      await request(app.getHttpServer())
        .put(
          `/api/v1/villages/${villageId}/names/${created.body.id}`,
        )
        .set('Authorization', auth.bearer.EDITOR)
        .send(updateBody)
        .expect(409);
    });

    it('allows only ADMIN to delete a village name', async () => {
      const { villageId, sourceId } = await createFixtures();

      const created = await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/names`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          name: 'Delete Test Name',
          nameType: 'SPELLING',
          sourceId,
        })
        .expect(201);

      await request(app.getHttpServer())
        .delete(
          `/api/v1/villages/${villageId}/names/${created.body.id}`,
        )
        .query({ version: created.body.version })
        .set('Authorization', auth.bearer.EDITOR)
        .expect(403);

      await request(app.getHttpServer())
        .delete(
          `/api/v1/villages/${villageId}/names/${created.body.id}`,
        )
        .query({ version: created.body.version })
        .set('Authorization', auth.bearer.ADMIN)
        .expect(204);
    });
  });

  describe('Name origins', () => {
    it('creates a name origin with PENDING status', async () => {
      const { villageId, sourceId } = await createFixtures();

      const response = await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/name-origins`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          meaning: 'Test meaning',
          explanation: 'Test explanation',
          sourceId,
        })
        .expect(201);

      expect(response.body.meaning).toBe('Test meaning');
      expect(response.body.dataStatus).toBe('PENDING');
    });

    it('lists name origins', async () => {
      const { villageId, sourceId } = await createFixtures();

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/name-origins`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          meaning: 'Listed test meaning',
          sourceId,
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/villages/${villageId}/name-origins`)
        .set('Authorization', auth.bearer.VIEWER)
        .expect(200);

      expect(response.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            meaning: 'Listed test meaning',
          }),
        ]),
      );
    });

    it('updates a name origin and increments its version', async () => {
      const { villageId, sourceId } = await createFixtures();

      const created = await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/name-origins`)
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          meaning: 'Meaning before update',
          sourceId,
        })
        .expect(201);

      const updated = await request(app.getHttpServer())
        .put(
          `/api/v1/villages/${villageId}/name-origins/${created.body.id}`,
        )
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          meaning: 'Meaning after update',
          version: Number(created.body.version),
        })
        .expect(200);

      expect(updated.body.meaning).toBe('Meaning after update');
      expect(Number(updated.body.version)).toBeGreaterThan(
        Number(created.body.version),
      );
    });

    it('rejects name-origin creation by VIEWER', async () => {
      const { villageId, sourceId } = await createFixtures();

      await request(app.getHttpServer())
        .post(`/api/v1/villages/${villageId}/name-origins`)
        .set('Authorization', auth.bearer.VIEWER)
        .send({
          meaning: 'Unauthorized meaning',
          sourceId,
        })
        .expect(403);
    });
  });
});
