import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

import { loginVillageTestUsers } from './village-auth.fixture';
import { assertSafeTestDatabase } from './population/helpers/test-database';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  let auth: Awaited<ReturnType<typeof loginVillageTestUsers>>;

  beforeAll(async () => {
    assertSafeTestDatabase(process.env.DB_DATABASE ?? '', process.env.DB_HOST ?? '');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    auth = await loginVillageTestUsers(app);
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .set('Authorization', auth.bearer.VIEWER)
      .expect(200)
      .expect('Hello World!');
  });

  it('requires authentication at the root', async () => {
    await request(app.getHttpServer()).get('/').expect(401);
  });

  afterAll(async () => {
    try { await auth?.cleanup(); } finally { await app?.close(); }
  });
});
