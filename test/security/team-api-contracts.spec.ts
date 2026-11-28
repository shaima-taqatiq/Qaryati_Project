import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Role } from '../../src/common/auth/role.enum';
import { CulturalElementController } from '../../src/cultural-element/controllers/cultural-element.controller';
import { CulturalElementService } from '../../src/cultural-element/services/cultural-element.service';
import { NearbyPlaceController } from '../../src/geography/controllers/nearby-place.controller';
import { NearbyPlaceService } from '../../src/geography/services/nearby-place.service';
import { VillageLocationController } from '../../src/geography/controllers/village-location.controller';
import { VillageLocationService } from '../../src/geography/services/village-location.service';
import { HistoricalEventController } from '../../src/history/controllers/historical-event.controller';
import { HistoricalEventService } from '../../src/history/services/historical-event.service';
import { HistoricalOverviewController } from '../../src/history/controllers/historical-overview.controller';
import { HistoricalOverviewService } from '../../src/history/services/historical-overview.service';
import { PopulationController } from '../../src/population/controllers/population.controller';
import { PopulationService } from '../../src/population/services/population.service';
import { PopulationReviewService } from '../../src/population/services/population-review.service';
import { NameOriginController } from '../../src/village/controllers/name-origin.controller';
import { NameOriginService } from '../../src/village/services/name-origins/name-origin.service';
import { VillageNameController } from '../../src/village/controllers/village-name.controller';
import { VillageNameService } from '../../src/village/services/names/village-name.service';
import { VillageController } from '../../src/village/controllers/village.controller';
import { VillageService } from '../../src/village/services/village.service';
const actor = '123';
const record = { id: 9, villageId: 4 };
const body = { version: 1 };
const base = '/api/v1/villages';
const nested = `${base}/4`;
const mock = () => ({
  findAll: jest.fn().mockResolvedValue([record]),
  findOne: jest.fn().mockResolvedValue(record),
  create: jest.fn().mockResolvedValue(record),
  update: jest.fn().mockResolvedValue(record),
  replace: jest.fn().mockResolvedValue(record),
  delete: jest.fn().mockResolvedValue(undefined),
  get: jest.fn().mockResolvedValue(record),
  put: jest.fn(),
  changeStatus: jest.fn().mockResolvedValue(record),
  reopen: jest.fn().mockResolvedValue(record),
});
const cultural = mock(),
  nearby = mock(),
  location = mock(),
  event = mock(),
  overview = mock(),
  population = mock(),
  review = mock(),
  origin = mock(),
  names = mock(),
  village = mock();

describe('Team API routing contracts with isolated mock services', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        CulturalElementController,
        NearbyPlaceController,
        VillageLocationController,
        HistoricalEventController,
        HistoricalOverviewController,
        PopulationController,
        NameOriginController,
        VillageNameController,
        VillageController,
      ],
      providers: [
        { provide: CulturalElementService, useValue: cultural },
        { provide: NearbyPlaceService, useValue: nearby },
        { provide: VillageLocationService, useValue: location },
        { provide: HistoricalEventService, useValue: event },
        { provide: HistoricalOverviewService, useValue: overview },
        { provide: PopulationService, useValue: population },
        { provide: PopulationReviewService, useValue: review },
        { provide: NameOriginService, useValue: origin },
        { provide: VillageNameService, useValue: names },
        { provide: VillageService, useValue: village },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => {
      req.user = { id: actor, role: Role.ADMIN };
      next();
    });

    await app.init();
  });
  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => {
    await app?.close();
  });

  type Case = {
    method: 'get' | 'post' | 'put' | 'patch' | 'delete';
    path: string;
    fn: jest.Mock;
    args: unknown[];
    status: number;
    header?: string;
    list?: boolean;
  };
  const cases: Case[] = [
    {
      method: 'get',
      path: `${nested}/cultural-elements`,
      fn: cultural.findAll,
      args: [4, {}, Role.ADMIN],
      status: 200,
      list: true,
    },
    {
      method: 'get',
      path: `${nested}/cultural-elements/9`,
      fn: cultural.findOne,
      args: [4, 9, Role.ADMIN],
      status: 200,
    },
    {
      method: 'post',
      path: `${nested}/cultural-elements`,
      fn: cultural.create,
      args: [4, body, actor],
      status: 201,
      header: `${nested}/cultural-elements/9`,
    },
    {
      method: 'put',
      path: `${nested}/cultural-elements/9`,
      fn: cultural.update,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'delete',
      path: `${nested}/cultural-elements/9?version=1`,
      fn: cultural.delete,
      args: [4, 9, '1', actor],
      status: 204,
    },
    {
      method: 'get',
      path: `${nested}/nearby-places`,
      fn: nearby.findAll,
      args: [4, {}],
      status: 200,
      list: true,
    },
    {
      method: 'get',
      path: `${nested}/nearby-places/9`,
      fn: nearby.findOne,
      args: [4, 9],
      status: 200,
    },
    {
      method: 'post',
      path: `${nested}/nearby-places`,
      fn: nearby.create,
      args: [4, body, actor],
      status: 201,
    },
    {
      method: 'put',
      path: `${nested}/nearby-places/9`,
      fn: nearby.replace,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'delete',
      path: `${nested}/nearby-places/9?version=1`,
      fn: nearby.delete,
      args: [4, 9, '1', actor],
      status: 204,
    },
    {
      method: 'get',
      path: `${nested}/location`,
      fn: location.get,
      args: [4],
      status: 200,
    },
    {
      method: 'get',
      path: `${nested}/history/events`,
      fn: event.findAll,
      args: [4, {}],
      status: 200,
      list: true,
    },
    {
      method: 'get',
      path: `${nested}/history/events/9`,
      fn: event.findOne,
      args: [4, 9],
      status: 200,
    },
    {
      method: 'post',
      path: `${nested}/history/events`,
      fn: event.create,
      args: [4, body, actor],
      status: 201,
    },
    {
      method: 'put',
      path: `${nested}/history/events/9`,
      fn: event.replace,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'patch',
      path: `${nested}/history/events/9/status`,
      fn: event.changeStatus,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'delete',
      path: `${nested}/history/events/9?version=1`,
      fn: event.delete,
      args: [4, 9, '1', actor],
      status: 204,
    },
    {
      method: 'get',
      path: `${nested}/history/overview`,
      fn: overview.get,
      args: [4],
      status: 200,
    },
    {
      method: 'patch',
      path: `${nested}/history/overview/status`,
      fn: overview.changeStatus,
      args: [4, body, actor],
      status: 200,
    },
    {
      method: 'get',
      path: `${nested}/population`,
      fn: population.findAll,
      args: [4, {}, undefined],
      status: 200,
      list: true,
    },
    {
      method: 'post',
      path: `${nested}/population`,
      fn: population.create,
      args: [4, body, actor],
      status: 201,
    },
    {
      method: 'put',
      path: `${nested}/population/9`,
      fn: population.update,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'patch',
      path: `${nested}/population/9/status`,
      fn: review.changeStatus,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'post',
      path: `${nested}/population/9/reopen`,
      fn: review.reopen,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'delete',
      path: `${nested}/population/9?version=1`,
      fn: population.delete,
      args: [4, 9, '1', actor],
      status: 204,
    },
    {
      method: 'get',
      path: `${nested}/name-origins`,
      fn: origin.findAll,
      args: [4, {}, undefined],
      status: 200,
      list: true,
    },
    {
      method: 'post',
      path: `${nested}/name-origins`,
      fn: origin.create,
      args: [4, body, actor],
      status: 201,
      header: `${nested}/name-origins/9`,
    },
    {
      method: 'put',
      path: `${nested}/name-origins/9`,
      fn: origin.update,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'get',
      path: `${nested}/names`,
      fn: names.findAll,
      args: [4, {}, undefined, undefined],
      status: 200,
      list: true,
    },
    {
      method: 'post',
      path: `${nested}/names`,
      fn: names.create,
      args: [4, body, actor],
      status: 201,
      header: `${nested}/names/9`,
    },
    {
      method: 'put',
      path: `${nested}/names/9`,
      fn: names.update,
      args: [4, 9, body, actor],
      status: 200,
    },
    {
      method: 'delete',
      path: `${nested}/names/9?version=1`,
      fn: names.delete,
      args: [4, 9, '1', actor],
      status: 204,
    },
    {
      method: 'get',
      path: base,
      fn: village.findAll,
      args: [{}],
      status: 200,
      list: true,
    },
    {
      method: 'get',
      path: `${base}/9`,
      fn: village.findOne,
      args: [9],
      status: 200,
    },
    {
      method: 'post',
      path: base,
      fn: village.create,
      args: [body, actor],
      status: 201,
      header: `${base}/9`,
    },
    {
      method: 'put',
      path: `${base}/9`,
      fn: village.update,
      args: [9, body, actor],
      status: 200,
    },
    {
      method: 'delete',
      path: `${base}/9`,
      fn: village.delete,
      args: [9, actor],
      status: 204,
    },
  ];
  it.each(cases)('$method $path returns $status', async (c) => {
    let req = request(app.getHttpServer())[c.method](c.path);
    if (['post', 'put', 'patch'].includes(c.method)) req = req.send(body);
    const response = await req.expect(c.status);
    if (c.header) expect(response.headers.location).toBe(c.header);
    if (c.status === 204) expect(response.text).toBe('');
    else expect(response.body).toEqual(c.list ? [record] : record);
    expect(c.fn).toHaveBeenCalledTimes(1);
    expect(c.fn).toHaveBeenCalledWith(...c.args);
  });
  it.each([true, false])('location PUT created=%s', async (created) => {
    location.put.mockResolvedValueOnce({ created, location: record });
    await request(app.getHttpServer())
      .put(`${nested}/location`)
      .send(body)
      .expect(created ? 201 : 200)
      .expect(record);
    expect(location.put).toHaveBeenCalledWith(4, body, actor);
  });
  it.each([true, false])('overview PUT created=%s', async (created) => {
    overview.put.mockResolvedValueOnce({ created, overview: record });
    await request(app.getHttpServer())
      .put(`${nested}/history/overview`)
      .send(body)
      .expect(created ? 201 : 200)
      .expect(record);
    expect(overview.put).toHaveBeenCalledWith(4, body, actor);
  });
  it.each([
    [`${base}/invalid/cultural-elements`, cultural.findAll],
    [`${nested}/cultural-elements/0`, cultural.findOne],
    [`${nested}/nearby-places/9007199254740992`, nearby.findOne],
    [`${base}/invalid/location`, location.get],
    [`${nested}/history/events/invalid`, event.findOne],
    [`${base}/invalid/history/overview`, overview.get],
    [`${base}/invalid/population`, population.findAll],
    [`${base}/invalid/name-origins`, origin.findAll],
    [`${base}/invalid/names`, names.findAll],
    [`${base}/invalid`, village.findOne],
  ] as const)('rejects invalid ID at %s', async (path, fn) => {
    await request(app.getHttpServer()).get(path).expect(400);
    expect(fn).not.toHaveBeenCalled();
  });
});
