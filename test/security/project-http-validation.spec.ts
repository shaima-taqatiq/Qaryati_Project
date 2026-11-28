import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { DataStatus } from '../../src/common/verification/data-status.enum';
import { NameType } from '../../src/village/entities/names/name-type.enum';
import { VillageNameController } from '../../src/village/controllers/village-name.controller';
import { VillageNameService } from '../../src/village/services/names/village-name.service';
import { NameOriginController } from '../../src/village/controllers/name-origin.controller';
import { NameOriginService } from '../../src/village/services/name-origins/name-origin.service';
import { GovernorateController } from '../../src/village/controllers/governorate.controller';
import { GovernorateService } from '../../src/village/services/governorate.service';
import { LocalAuthorityController } from '../../src/village/controllers/local-authority.controller';
import { LocalAuthorityService } from '../../src/village/services/local-authority.service';
import { VillageController } from '../../src/village/controllers/village.controller';
import { VillageService } from '../../src/village/services/village.service';
import { HistoricalEventController } from '../../src/history/controllers/historical-event.controller';
import { HistoricalEventService } from '../../src/history/services/historical-event.service';
import { NearbyPlaceController } from '../../src/geography/controllers/nearby-place.controller';
import { NearbyPlaceService } from '../../src/geography/services/nearby-place.service';
import { PopulationController } from '../../src/population/controllers/population.controller';
import { PopulationService } from '../../src/population/services/population.service';
import { PopulationReviewService } from '../../src/population/services/population-review.service';

const mock = () => ({
  findAll: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue({ id: 4 }),
  create: jest.fn().mockResolvedValue({ id: 4 }),
  update: jest.fn().mockResolvedValue({ id: 4 }),
});
const names = mock(),
  origins = mock(),
  governorates = mock(),
  authorities = mock(),
  villages = mock(),
  events = mock(),
  nearby = mock(),
  population = mock();
const base = '/api/v1/villages';
describe('HTTP validation with production-equivalent pipe and isolated services', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        VillageNameController,
        NameOriginController,
        GovernorateController,
        LocalAuthorityController,
        VillageController,
        HistoricalEventController,
        NearbyPlaceController,
        PopulationController,
      ],
      providers: [
        { provide: VillageNameService, useValue: names },
        { provide: NameOriginService, useValue: origins },
        { provide: GovernorateService, useValue: governorates },
        { provide: LocalAuthorityService, useValue: authorities },
        { provide: VillageService, useValue: villages },
        { provide: HistoricalEventService, useValue: events },
        { provide: NearbyPlaceService, useValue: nearby },
        { provide: PopulationService, useValue: population },
        { provide: PopulationReviewService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use((req: any, _res: any, next: () => void) => {
      req.user = { id: '42', role: 'ADMIN' };
      next();
    });
    await app.init();
  });
  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => {
    await app?.close();
  });
  it('accepts valid name filters', async () => {
    const nameType = Object.values(NameType)[0];
    await request(app.getHttpServer())
      .get(`${base}/4/names`)
      .query({
        page: '2',
        size: '10',
        nameType,
        dataStatus: DataStatus.VERIFIED,
      })
      .expect(200);
    expect(names.findAll).toHaveBeenCalledWith(
      4,
      expect.objectContaining({ page: 2, size: 10 }),
      nameType,
      DataStatus.VERIFIED,
    );
  });
  it('accepts valid origin filters', async () => {
    await request(app.getHttpServer())
      .get(`${base}/4/name-origins`)
      .query({ dataStatus: DataStatus.VERIFIED })
      .expect(200);
    expect(origins.findAll).toHaveBeenCalledWith(
      4,
      expect.objectContaining({ page: 1, size: 20 }),
      DataStatus.VERIFIED,
    );
  });
  it.each([
    [`${base}/4/names?nameType=INVALID`, names.findAll],
    [`${base}/4/names?dataStatus=INVALID`, names.findAll],
    [`${base}/4/name-origins?dataStatus=INVALID`, origins.findAll],
    [`${base}/4/name-origins?unknown=1`, origins.findAll],
    [`${base}?page=1e3`, villages.findAll],
    [`${base}?page=9007199254740991&size=100`, villages.findAll],
    [`${base}/4/history/events?sort=id`, events.findAll],
    [`${base}/4/history/events?page=9007199254740991&size=100`, events.findAll],
    [`${base}/4/nearby-places?page=0`, nearby.findAll],
    [`${base}/4/population?size=101`, population.findAll],
  ] as const)('rejects invalid query %s', async (path, fn) => {
    const res = await request(app.getHttpServer()).get(path).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400 });
    expect(fn).not.toHaveBeenCalled();
  });
  const idRoutes = [
    ['/governorates/', '', governorates.findOne],
    ['/local-authorities/', '', authorities.findOne],
    [`${base}/`, '', villages.findOne],
    [`${base}/`, '/names', names.findAll],
    [`${base}/`, '/name-origins', origins.findAll],
    [`${base}/`, '/history/events', events.findAll],
    [`${base}/`, '/nearby-places', nearby.findAll],
    [`${base}/`, '/population', population.findAll],
  ] as const;
  describe.each(idRoutes)('safe IDs at %s :id %s', (prefix, suffix, fn) => {
    it.each([
      '0',
      '-1',
      '1.5',
      '1e3',
      '0x10',
      '9007199254740992',
      '1.00000000000000001',
    ])('rejects %s', async (id) => {
      await request(app.getHttpServer())
        .get(prefix + id + suffix)
        .expect(400);
      expect(fn).not.toHaveBeenCalled();
    });
  });
  it.each([true, '1e3', 0, 9007199254740992, null])(
    'rejects invalid sourceId %p',
    async (sourceId) => {
      await request(app.getHttpServer())
        .post(`${base}/4/name-origins`)
        .send({ meaning: 'Fixture', sourceId })
        .expect(400);
      expect(origins.create).not.toHaveBeenCalled();
    },
  );
  it('rejects null required update field', async () => {
    await request(app.getHttpServer())
      .put(`${base}/4/name-origins/9`)
      .send({ version: 1, meaning: null })
      .expect(400);
    expect(origins.update).not.toHaveBeenCalled();
  });
  it('rejects invalid administrative body', async () => {
    await request(app.getHttpServer())
      .post('/local-authorities')
      .send({
        governorateId: true,
        nameAr: 'Fixture',
        authorityType: 'MUNICIPALITY',
      })
      .expect(400);
    expect(authorities.create).not.toHaveBeenCalled();
  });
});
