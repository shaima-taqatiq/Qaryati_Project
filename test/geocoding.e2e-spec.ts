import { INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BearerFixture, BearerFixtureModule, testAccount } from './bearer.fixture';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AuditService } from '../src/audit/audit.service';
import { JwtAuthGuard } from '../src/common/auth/jwt-auth.guard';
import { Role } from '../src/common/auth/role.enum';
import { RolesGuard } from '../src/common/auth/roles.guard';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { GEOCODING_PROVIDER } from '../src/geocoding/geocoding-provider';
import { GEOCODING_CONFIG } from '../src/geocoding/geocoding.config';
import { GeocodingModule } from '../src/geocoding/geocoding.module';
import { ProviderFailure } from '../src/geocoding/provider-reliability';
import { VillageLocationService } from '../src/geography/services/village-location.service';
import { UsersService } from '../src/users/users.service';
import { Village } from '../src/village/entities/village.entity';
import { VillageService } from '../src/village/services/village.service';
import { VillageModule } from '../src/village/village.module';

const village = { id: 7, nameAr: 'قرية', nameEn: 'Village', governorate: { id: 1, nameAr: 'محافظة', nameEn: 'District' } };
const findOne = jest.fn(async ({ where }: { where: { id: number } }) => where.id === village.id ? village : null);
const transaction = jest.fn();
@Module({
  providers: [VillageService, { provide: AuditService, useValue: Object.create(AuditService.prototype) }, { provide: DataSource, useValue: { transaction } },
    { provide: getRepositoryToken(Village), useValue: { findOne } }],
  exports: [VillageService],
})
class FixtureVillageModule {}

describe('Village location candidates (HTTP)', () => {
  let app: INestApplication;
  let bearer: BearerFixture;
  const lookup = jest.fn();
  const attribution = { text: 'Fixture contributors', url: 'https://example.test/credits' };
  const first = { label: 'First', latitude: 31.5, longitude: 35.2 };
  const result = { provider: 'fixture', attribution, candidates: [first] };
  const get = (id = '7') => request(app.getHttpServer()).get('/api/v1/villages/' + id + '/location/candidates');
  const authorized = (id = '7', role = Role.VIEWER) => get(id).set('Authorization', 'Bearer ' + bearer.issue(role));

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [GeocodingModule, BearerFixtureModule],
      providers: [
        { provide: UsersService, useValue: { findById: testAccount } },
        { provide: APP_GUARD, useClass: JwtAuthGuard }, { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).overrideModule(VillageModule).useModule(FixtureVillageModule)
      .overrideProvider(GEOCODING_CONFIG).useValue(null)
      .overrideProvider(GEOCODING_PROVIDER).useValue({ lookup }).compile();
    app = module.createNestApplication();
    const tracing = new RequestIdMiddleware();
    app.use(tracing.use.bind(tracing));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    bearer = module.get(BearerFixture);
  });
  beforeEach(() => {
    jest.clearAllMocks();
    lookup.mockReset().mockResolvedValue(result);
  });
  afterAll(async () => { await app?.close(); });

  it.each(Object.values(Role))('allows %s to read normalized candidates', async role => {
    const response = await authorized('7', role).expect(200);
    expect(response.body).toEqual({ villageId: 7, ...result });
    expect(lookup).toHaveBeenCalledTimes(1);
  });
  it.each(['missing', 'invalid'])('rejects a %s JWT before lookup', async kind => {
    const req = get();
    if (kind === 'invalid') req.set('Authorization', 'Bearer invalid');
    await req.expect(401).expect(({ body }) => expect(body.code).toBe('UNAUTHORIZED'));
    expect(findOne).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });
  it.each(['0', '-1', 'text', '1e1', '1.0000000000000001', '9007199254740992'])('rejects invalid ID %s', async id => {
    await authorized(id).expect(400).expect(({ body }) => expect(body.code).toBe('VALIDATION_ERROR'));
    expect(findOne).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });
  it('returns 404 for an unknown village before calling the provider', async () => {
    await authorized('8').expect(404).expect(({ body }) => expect(body.code).toBe('RESOURCE_NOT_FOUND'));
    expect(lookup).not.toHaveBeenCalled();
  });
  it.each([[], [first, { ...first, label: 'Second' }, { ...first, label: 'Third' }]].map(candidates => ({ candidates })))(
    'preserves empty or ambiguous provider results %#', async ({ candidates }) => {
      lookup.mockResolvedValueOnce({ ...result, candidates });
      await authorized().expect(200).expect(({ body }) => expect(body).toEqual({ villageId: 7, ...result, candidates }));
    });
  it('returns the standard 503 error with the request ID', async () => {
    lookup.mockRejectedValueOnce(new ProviderFailure('upstream'));
    const response = await authorized().set('X-Request-Id', 'geocoding-test').expect(503);
    expect(response.body).toMatchObject({ code: 'EXTERNAL_SERVICE_UNAVAILABLE', requestId: 'geocoding-test' });
  });
  it('uses stored names even with extra query parameters and performs no location or audit write', async () => {
    const put = jest.spyOn(VillageLocationService.prototype, 'put');
    const audit = jest.spyOn(AuditService.prototype, 'record');
    try {
      await authorized().query({ q: 'other address', url: 'https://example.test/other' }).expect(200);
      expect(lookup).toHaveBeenCalledWith({
        nameAr: village.nameAr, nameEn: village.nameEn,
        governorate: expect.objectContaining({ nameAr: village.governorate.nameAr }),
      }, expect.any(Number));
      expect(transaction).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    } finally {
      put.mockRestore();
      audit.mockRestore();
    }
  });
});
