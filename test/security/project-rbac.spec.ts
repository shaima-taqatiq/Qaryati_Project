import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuthModule } from '../../src/auth/auth.module';
import { AuthService } from '../../src/auth/auth.service';
import { Role } from '../../src/common/auth/role.enum';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { UsersService } from '../../src/users/users.service';
import { AppController } from '../../src/app.controller';
import { AppService } from '../../src/app.service';
import { AuditController } from '../../src/audit/audit.controller';
import { AuditReaderService } from '../../src/audit/audit-reader.service';
import { CulturalElementController } from '../../src/cultural-element/controllers/cultural-element.controller';
import { CulturalElementService } from '../../src/cultural-element/services/cultural-element.service';
import { EconomicActivityController } from '../../src/economic-activity/economic-activity.controller';
import { EconomicActivityService } from '../../src/economic-activity/economic-activity.service';
import { FacilityController } from '../../src/facility/facility.controller';
import { FacilityService } from '../../src/facility/facility.service';
import { GeocodingController } from '../../src/geocoding/geocoding.controller';
import { GeocodingService } from '../../src/geocoding/geocoding.service';
import { NearbyPlaceController } from '../../src/geography/controllers/nearby-place.controller';
import { NearbyPlaceService } from '../../src/geography/services/nearby-place.service';
import { VillageLocationController } from '../../src/geography/controllers/village-location.controller';
import { VillageLocationService } from '../../src/geography/services/village-location.service';
import { HistoricalEventController } from '../../src/history/controllers/historical-event.controller';
import { HistoricalEventService } from '../../src/history/services/historical-event.service';
import { HistoricalOverviewController } from '../../src/history/controllers/historical-overview.controller';
import { HistoricalOverviewService } from '../../src/history/services/historical-overview.service';
import { LandmarkController } from '../../src/landmark/controllers/landmark.controller';
import { LandmarkService } from '../../src/landmark/services/landmark.service';
import { PopulationController } from '../../src/population/controllers/population.controller';
import { PopulationService } from '../../src/population/services/population.service';
import { PopulationReviewService } from '../../src/population/services/population-review.service';
import { SourceController } from '../../src/source/controllers/source.controller';
import { SourceService } from '../../src/source/services/source.service';
import { VerificationController } from '../../src/verification/verification.controller';
import { VerificationService } from '../../src/verification/verification.service';
import { GovernorateController } from '../../src/village/controllers/governorate.controller';
import { GovernorateService } from '../../src/village/services/governorate.service';
import { LocalAuthorityController } from '../../src/village/controllers/local-authority.controller';
import { LocalAuthorityService } from '../../src/village/services/local-authority.service';
import { NameOriginController } from '../../src/village/controllers/name-origin.controller';
import { NameOriginService } from '../../src/village/services/name-origins/name-origin.service';
import { VillageNameController } from '../../src/village/controllers/village-name.controller';
import { VillageNameService } from '../../src/village/services/names/village-name.service';
import { VillageController } from '../../src/village/controllers/village.controller';
import { VillageService } from '../../src/village/services/village.service';

// Authorization only: DTO validation and database
// behavior are tested separately.

const record = { id: 9, villageId: 4 };

const makeService = () => ({
  ...Object.fromEntries(
    [
      'findAll',
      'findOne',
      'create',
      'update',
      'replace',
      'remove',
      'delete',
      'get',
      'changeStatus',
      'reopen',
      'verifyVillageName',
      'verifyNameOrigin',
      'getHello',
    ].map((name) => [name, jest.fn().mockResolvedValue(record)]),
  ),

  put: jest.fn().mockResolvedValue({
    created: false,
    location: record,
    overview: record,
  }),

  lookupVillage: jest.fn().mockResolvedValue({
    provider: 'fixture',
    attribution: {
      text: 'fixture',
      url: '',
    },
    candidates: [],
  }),
});

const serviceTypes = [
  AppService,
  AuditReaderService,
  CulturalElementService,
  EconomicActivityService,
  FacilityService,
  GeocodingService,
  NearbyPlaceService,
  VillageLocationService,
  HistoricalEventService,
  HistoricalOverviewService,
  LandmarkService,
  PopulationService,
  PopulationReviewService,
  SourceService,
  VerificationService,
  GovernorateService,
  LocalAuthorityService,
  NameOriginService,
  VillageNameService,
  VillageService,
];

const services = serviceTypes.map((provide) => ({
  provide,
  useValue: makeService(),
}));

const account = {
  id: '42',
  username: 'guard_fixture',
  email: 'guard@example.test',
  role: Role.ADMIN,
  enabled: true,
};

const users = {
  findById: jest.fn(),
  findAll: jest.fn().mockResolvedValue([account]),
  findPaginated: jest.fn().mockResolvedValue(record),
  findOne: jest.fn().mockResolvedValue(account),
  createUser: jest.fn().mockResolvedValue(record),
  updateRole: jest.fn().mockResolvedValue(record),
  updateStatus: jest.fn().mockResolvedValue(record),
};

const policies = {
  all: Object.values(Role),
  edit: [Role.ADMIN, Role.EDITOR],
  review: [Role.ADMIN, Role.VERIFIER],
  admin: [Role.ADMIN],
};

const routes = [
  ['get', '/api/v1/villages/4/cultural-elements', 'all'],
  ['get', '/api/v1/villages/4/cultural-elements/9', 'all'],
  ['post', '/api/v1/villages/4/cultural-elements', 'edit'],
  ['put', '/api/v1/villages/4/cultural-elements/9', 'edit'],
  ['delete', '/api/v1/villages/4/cultural-elements/9?version=1', 'admin'],

  ['get', '/api/v1/villages/4/economic-activities', 'all'],
  ['get', '/api/v1/villages/4/economic-activities/9', 'all'],
  ['post', '/api/v1/villages/4/economic-activities', 'edit'],
  ['put', '/api/v1/villages/4/economic-activities/9', 'edit'],
  ['delete', '/api/v1/villages/4/economic-activities/9?version=1', 'admin'],

  ['get', '/api/v1/villages/4/facilities', 'all'],
  ['get', '/api/v1/villages/4/facilities/9', 'all'],
  ['post', '/api/v1/villages/4/facilities', 'edit'],
  ['put', '/api/v1/villages/4/facilities/9', 'edit'],
  ['delete', '/api/v1/villages/4/facilities/9?version=1', 'admin'],

  ['get', '/api/v1/villages/4/nearby-places', 'all'],
  ['get', '/api/v1/villages/4/nearby-places/9', 'all'],
  ['post', '/api/v1/villages/4/nearby-places', 'edit'],
  ['put', '/api/v1/villages/4/nearby-places/9', 'edit'],
  ['delete', '/api/v1/villages/4/nearby-places/9?version=1', 'admin'],

  //
  ['get', '/api/v1/villages/4/landmarks', 'all'],
  ['get', '/api/v1/villages/4/landmarks/9', 'all'],
  ['post', '/api/v1/villages/4/landmarks', 'edit'],
  ['put', '/api/v1/villages/4/landmarks/9', 'edit'],
  ['delete', '/api/v1/villages/4/landmarks/9?version=1', 'admin'],

  ['get', '/api/v1/villages/4/history/events', 'all'],
  ['get', '/api/v1/villages/4/history/events/9', 'all'],
  ['post', '/api/v1/villages/4/history/events', 'edit'],
  ['put', '/api/v1/villages/4/history/events/9', 'edit'],
  ['delete', '/api/v1/villages/4/history/events/9?version=1', 'admin'],
  ['patch', '/api/v1/villages/4/history/events/9/status', 'review'],

  ['get', '/api/v1/villages/4/location', 'all'],
  ['put', '/api/v1/villages/4/location', 'edit'],

  ['get', '/api/v1/villages/4/history/overview', 'all'],
  ['put', '/api/v1/villages/4/history/overview', 'edit'],
  ['patch', '/api/v1/villages/4/history/overview/status', 'review'],

  ['get', '/api/v1/villages/4/location/candidates', 'all'],

  ['get', '/api/v1/villages/4/population', 'all'],
  ['post', '/api/v1/villages/4/population', 'edit'],
  ['put', '/api/v1/villages/4/population/9', 'edit'],
  ['delete', '/api/v1/villages/4/population/9?version=1', 'admin'],

  ['get', '/api/v1/villages/4/names', 'all'],
  ['post', '/api/v1/villages/4/names', 'edit'],
  ['put', '/api/v1/villages/4/names/9', 'edit'],
  ['delete', '/api/v1/villages/4/names/9?version=1', 'admin'],

  ['get', '/api/v1/villages/4/name-origins', 'all'],
  ['post', '/api/v1/villages/4/name-origins', 'edit'],
  ['put', '/api/v1/villages/4/name-origins/9', 'edit'],

  ['patch', '/api/v1/villages/4/population/9/status', 'review'],
  ['post', '/api/v1/villages/4/population/9/reopen', 'review'],

  ['get', '/api/v1/villages', 'all'],
  ['get', '/api/v1/villages/9', 'all'],
  ['post', '/api/v1/villages', 'edit'],
  ['put', '/api/v1/villages/9', 'edit'],

  ['get', '/api/v1/sources', 'all'],
  ['get', '/api/v1/sources/9', 'all'],
  ['post', '/api/v1/sources', 'edit'],
  ['put', '/api/v1/sources/9', 'edit'],

  ['get', '/governorates', 'all'],
  ['get', '/governorates/9', 'all'],
  ['post', '/governorates', 'admin'],
  ['put', '/governorates/9', 'admin'],

  ['get', '/local-authorities', 'all'],
  ['get', '/local-authorities/9', 'all'],
  ['post', '/local-authorities', 'admin'],
  ['put', '/local-authorities/9', 'admin'],

  ['delete', '/api/v1/villages/9', 'admin'],

  ['get', '/', 'all'],

  ['get', '/api/v1/audit-logs', 'admin'],

  ['get', '/api/v1/users', 'admin'],
  ['get', '/api/v1/users/paginated', 'admin'],
  ['get', '/api/v1/users/43', 'admin'],
  ['post', '/api/v1/users', 'admin'],
  ['patch', '/api/v1/users/43/role', 'admin'],
  ['patch', '/api/v1/users/43/status', 'admin'],

  ['patch', '/api/v1/verification/village-names/9/status', 'review'],
  ['patch', '/api/v1/verification/name-origins/9/status', 'review'],
] as const;

const calls = () => [
  ...services.flatMap((s) => Object.values(s.useValue)),
  users.findAll,
  users.findPaginated,
  users.findOne,
  users.createUser,
  users.updateRole,
  users.updateStatus,
];

describe('Project-wide production JWT and RBAC over HTTP', () => {
  let app: INestApplication;
  let jwt: JwtService;

  beforeAll(async () => {
    const secret = randomBytes(48).toString('hex');

    const module = await Test.createTestingModule({
      imports: [AuthModule],

      controllers: [
        AppController,
        AuditController,
        CulturalElementController,
        EconomicActivityController,
        FacilityController,
        GeocodingController,
        NearbyPlaceController,
        VillageLocationController,
        HistoricalEventController,
        HistoricalOverviewController,
        LandmarkController,
        PopulationController,
        SourceController,
        VerificationController,
        GovernorateController,
        LocalAuthorityController,
        NameOriginController,
        VillageNameController,
        VillageController,
      ],

      providers: services,
    })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub(users))

      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
      })

      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})

      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})

      .overrideProvider(UsersService)
      .useValue(users)

      .overrideProvider(AuthService)
      .useValue({
        login: jest.fn(),
      })

      .compile();

    app = module.createNestApplication();

    app.useGlobalFilters(new HttpExceptionFilter());

    await app.init();

    jwt = app.get(JwtService);
  });

  beforeEach(() => {
    jest.clearAllMocks();

    users.findById.mockResolvedValue(account);
  });

  afterAll(async () => {
    await app?.close();
  });

  describe.each(routes)('%s %s (%s)', (method, path, policy) => {
    it('rejects anonymous access', async () => {
      await request(app.getHttpServer())[method](path).expect(401);

      for (const fn of calls()) {
        expect(fn).not.toHaveBeenCalled();
      }
    });

    it.each(Object.values(Role))('enforces current role %s', async (role) => {
      users.findById.mockResolvedValue({
        ...account,
        role,
      });

      const token = jwt.sign({
        jti: randomUUID(),
        sub: '42',
        role: Role.ADMIN,
      });

      const req = request(app.getHttpServer())
        [method](path)
        .auth(token, { type: 'bearer' });

      if (method === 'post' || method === 'put' || method === 'patch') {
        req.send({
          version: 1,
          status: 'VERIFIED',
          role: Role.EDITOR,
          enabled: true,
        });
      }

      const response = await req;

      if (policies[policy].includes(role)) {
        expect([200, 201, 204]).toContain(response.status);

        expect(calls().some((fn) => fn.mock.calls.length > 0)).toBe(true);
      } else {
        expect(response.status).toBe(403);

        for (const fn of calls()) {
          expect(fn).not.toHaveBeenCalled();
        }
      }
    });
  });
});
