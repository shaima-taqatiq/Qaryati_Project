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

describe('Village CRUD API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let auth: Awaited<ReturnType<typeof loginVillageTestUsers>>;

  const slug = 'e2e-village-create';

  const validVillage = {
    slug,
    nameAr: 'قرية اختبار',
    nameEn: 'E2E Test Village',
    governorateId: 4,
  };

  async function cleanTestVillages(): Promise<void> {
    await dataSource
      .createQueryBuilder()
      .delete()
      .from('village')
      .where('"slug" LIKE :prefix', { prefix: 'e2e-village-%' })
      .execute();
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
    await cleanTestVillages();
  });

  beforeEach(async () => {
    await cleanTestVillages();
  });

  afterAll(async () => {
    try {
      await cleanTestVillages();
    } finally {
      try {
        await auth?.cleanup();
      } finally {
        await app?.close();
      }
    }
  });

  it('creates a village for EDITOR and returns 201 with Location', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    expect(response.body.slug).toBe(slug);
    expect(Number(response.body.governorate.id)).toBe(4);
    expect(response.headers.location).toBe(
      `/api/v1/villages/${response.body.id}`,
    );
  });

  it('forbids VIEWER from creating a village', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.VIEWER)
      .send(validVillage)
      .expect(403);
  });

  it('rejects creation without a role', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/villages')
      .send(validVillage)
      .expect(401);
  });

  it('rejects an invalid slug with 400 and fieldErrors', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send({ ...validVillage, slug: 'Invalid Slug!' })
      .expect(400);

    expect(response.body).toHaveProperty('fieldErrors');
  });

  it('returns 409 when the slug already exists', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(409);
  });

  it('returns 422 when the governorate does not exist', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send({
        ...validVillage,
        slug: 'e2e-village-missing-governorate',
        governorateId: 999999,
      })
      .expect(422);
  });

  it('rejects unknown properties with 400', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send({ ...validVillage, id: 999 })
      .expect(400);
  });

  it('gets a village by ID', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.VIEWER)
      .expect(200);

    expect(response.body.slug).toBe(slug);
  });

  it('returns 404 for a village that does not exist', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/villages/999999')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(404);
  });

  it('updates a village and increments version', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    const response = await request(app.getHttpServer())
      .put(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.EDITOR)
      .send({
        nameAr: 'قرية محدثة',
        nameEn: 'Updated Village',
        governorateId: 4,
        version: created.body.version,
      })
      .expect(200);

    expect(response.body.nameEn).toBe('Updated Village');
    expect(response.body.version).toBe(Number(created.body.version) + 1);
  });

  it('rejects an update with a stale version', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    const updateBody = {
      nameAr: 'قرية محدثة',
      governorateId: 4,
      version: created.body.version,
    };

    await request(app.getHttpServer())
      .put(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.EDITOR)
      .send(updateBody)
      .expect(200);

    await request(app.getHttpServer())
      .put(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.EDITOR)
      .send(updateBody)
      .expect(409);
  });

  it('rejects an update without version', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    await request(app.getHttpServer())
      .put(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.EDITOR)
      .send({
        nameAr: 'قرية محدثة',
        governorateId: 4,
      })
      .expect(400);
  });

  it('forbids EDITOR from deleting a village', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.EDITOR)
      .expect(403);
  });

  it('allows ADMIN to delete a village and then returns 404', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/villages')
      .set('Authorization', auth.bearer.EDITOR)
      .send(validVillage)
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.ADMIN)
      .expect(204);

    await request(app.getHttpServer())
      .get(`/api/v1/villages/${created.body.id}`)
      .set('Authorization', auth.bearer.VIEWER)
      .expect(404);
  });

  describe('Village search and filtering', () => {
    it('searches villages by partial English name', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/villages')
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          ...validVillage,
          slug: 'e2e-village-search-english',
          nameEn: 'UniqueSearchEnglishVillage',
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get('/api/v1/villages?search=SearchEnglish')
        .set('Authorization', auth.bearer.VIEWER)
        .expect(200);

      expect(response.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: 'e2e-village-search-english' }),
        ]),
      );
    });

    it('searches villages by Arabic name', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/villages')
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          ...validVillage,
          slug: 'e2e-village-search-arabic',
          nameAr: 'قريةبحثمميزة',
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/villages?search=${encodeURIComponent('بحثمميزة')}`)
        .set('Authorization', auth.bearer.VIEWER)
        .expect(200);

      expect(response.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: 'e2e-village-search-arabic' }),
        ]),
      );
    });

    it('combines search with governorate filtering', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/villages')
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          ...validVillage,
          slug: 'e2e-village-search-filter',
          nameEn: 'UniqueCombinedSearchVillage',
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get('/api/v1/villages?search=CombinedSearch&governorateId=4')
        .set('Authorization', auth.bearer.VIEWER)
        .expect(200);

      expect(response.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: 'e2e-village-search-filter' }),
        ]),
      );
    });

    it('treats whitespace-only search as no search filter', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/villages')
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          ...validVillage,
          slug: 'e2e-village-search-whitespace',
        })
        .expect(201);

      const response = await request(app.getHttpServer())
        .get('/api/v1/villages?search=%20%20%20')
        .set('Authorization', auth.bearer.VIEWER)
        .expect(200);

      expect(response.body.content).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: 'e2e-village-search-whitespace' }),
        ]),
      );
    });
  });
  it('returns a paginated villages response', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/villages?page=1&size=10')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(200);

    expect(response.body).toHaveProperty('content');
    expect(response.body).toHaveProperty('page', 1);
    expect(response.body).toHaveProperty('size', 10);
    expect(response.body).toHaveProperty('totalElements');
    expect(response.body).toHaveProperty('totalPages');
  });

  it('rejects page size greater than 100', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/villages?page=1&size=101')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(400);
  });

  it('rejects an invalid sort field', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/villages?sort=unknownField,asc')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(400);
  });

  it('returns 422 when local authority belongs to another governorate', async () => {
    const result = await dataSource.query(
      `INSERT INTO local_authority
        (governorate_id, name_ar, name_en, authority_type)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [1, 'E2E Test Authority', 'E2E Test Authority', 'MUNICIPALITY'],
    );

    const authorityId = result[0].id;

    try {
      await request(app.getHttpServer())
        .post('/api/v1/villages')
        .set('Authorization', auth.bearer.EDITOR)
        .send({
          ...validVillage,
          slug: 'e2e-village-wrong-authority',
          governorateId: 4,
          localAuthorityId: Number(authorityId),
        })
        .expect(422);
    } finally {
      await dataSource.query(
        'DELETE FROM local_authority WHERE id = $1',
        [authorityId],
      );
    }
  });
});





