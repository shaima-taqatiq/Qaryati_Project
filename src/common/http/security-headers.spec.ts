import { Module, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { setupSwaggerUi } from '../../documentation/swagger-ui';
import { applySecurityHeaders } from './security-headers';

@Module({})
class EmptyModule {}

describe('Baseline security headers', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [EmptyModule],
    }).compile();
    app = module.createNestApplication();
    applySecurityHeaders(app);
    setupSwaggerUi(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  const expectHardened = (response: request.Response) => {
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  };

  it('hardens API responses, including errors', async () => {
    expectHardened(await request(app.getHttpServer()).get('/api/v1/missing').expect(404));
  });

  it('keeps Swagger UI and its local assets working', async () => {
    const page = await request(app.getHttpServer()).get('/api/docs/').expect(200);
    expectHardened(page);
    expect(page.text).toContain('swagger-ui-bundle.js');

    const bundle = await request(app.getHttpServer())
      .get('/api/docs/swagger-ui-bundle.js')
      .expect(200);
    expectHardened(bundle);
    expect(bundle.headers['content-type']).toMatch(/javascript/);

    const contract = await request(app.getHttpServer())
      .get('/api/docs/openapi.json')
      .expect(200);
    expectHardened(contract);
    expect(contract.body.openapi).toBe('3.0.3');
  });
});
