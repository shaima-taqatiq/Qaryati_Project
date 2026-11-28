import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { GovernorateController } from '../../src/village/controllers/governorate.controller';
import { GovernorateService } from '../../src/village/services/governorate.service';
import { LocalAuthorityController } from '../../src/village/controllers/local-authority.controller';
import { LocalAuthorityService } from '../../src/village/services/local-authority.service';

describe('Administrative API routing and parameter contracts', () => {
  let app: INestApplication;

  const governorate = {
    id: 4,
    nameEn: 'Ramallah',
  };

  const authority = {
    id: 10,
    governorateId: 4,
    nameEn: 'Test Authority',
  };

  const governorates = {
    findAll: jest.fn().mockResolvedValue([governorate]),
    findOne: jest.fn().mockResolvedValue(governorate),
    create: jest.fn().mockResolvedValue(governorate),
    update: jest.fn().mockResolvedValue(governorate),
  };

  const authorities = {
    findAll: jest.fn().mockResolvedValue([authority]),
    findOne: jest.fn().mockResolvedValue(authority),
    create: jest.fn().mockResolvedValue(authority),
    update: jest.fn().mockResolvedValue(authority),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [GovernorateController, LocalAuthorityController],
      providers: [
        {
          provide: GovernorateService,
          useValue: governorates,
        },
        {
          provide: LocalAuthorityService,
          useValue: authorities,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('Governorates', () => {
    it('lists governorates', async () => {
      await request(app.getHttpServer())
        .get('/governorates')
        .expect(200)
        .expect([governorate]);

      expect(governorates.findAll).toHaveBeenCalledTimes(1);
    });

    it('reads a governorate using a numeric ID', async () => {
      await request(app.getHttpServer())
        .get('/governorates/4')
        .expect(200)
        .expect(governorate);

      expect(governorates.findOne).toHaveBeenCalledWith(4);
    });

    it('rejects an invalid governorate ID', async () => {
      await request(app.getHttpServer())
        .get('/governorates/invalid')
        .expect(400);

      expect(governorates.findOne).not.toHaveBeenCalled();
    });

    it('forwards the create request to the service', async () => {
      const body = { nameEn: 'Test Governorate' };

      await request(app.getHttpServer())
        .post('/governorates')
        .send(body)
        .expect(201)
        .expect(governorate);

      expect(governorates.create).toHaveBeenCalledWith(body);
    });

    it('forwards the numeric ID and update body', async () => {
      const body = { nameEn: 'Updated Governorate' };

      await request(app.getHttpServer())
        .put('/governorates/4')
        .send(body)
        .expect(200)
        .expect(governorate);

      expect(governorates.update).toHaveBeenCalledWith(4, body);
    });

    it('rejects an invalid update ID', async () => {
      await request(app.getHttpServer())
        .put('/governorates/invalid')
        .send({ nameEn: 'Updated' })
        .expect(400);

      expect(governorates.update).not.toHaveBeenCalled();
    });
  });

  describe('Local Authorities', () => {
    it('lists authorities without a filter', async () => {
      await request(app.getHttpServer())
        .get('/local-authorities')
        .expect(200)
        .expect([authority]);

      expect(authorities.findAll).toHaveBeenCalledWith(undefined);
    });

    it('converts the governorate filter to a number', async () => {
      await request(app.getHttpServer())
        .get('/local-authorities?governorateId=4')
        .expect(200)
        .expect([authority]);

      expect(authorities.findAll).toHaveBeenCalledWith(4);
    });

    it('reads an authority using a numeric ID', async () => {
      await request(app.getHttpServer())
        .get('/local-authorities/10')
        .expect(200)
        .expect(authority);

      expect(authorities.findOne).toHaveBeenCalledWith(10);
    });

    it('rejects an invalid authority ID', async () => {
      await request(app.getHttpServer())
        .get('/local-authorities/invalid')
        .expect(400);

      expect(authorities.findOne).not.toHaveBeenCalled();
    });

    it('forwards the create request to the service', async () => {
      const body = {
        governorateId: 4,
        nameEn: 'Test Authority',
      };

      await request(app.getHttpServer())
        .post('/local-authorities')
        .send(body)
        .expect(201)
        .expect(authority);

      expect(authorities.create).toHaveBeenCalledWith(body);
    });

    it('forwards the numeric ID and update body', async () => {
      const body = { nameEn: 'Updated Authority' };

      await request(app.getHttpServer())
        .put('/local-authorities/10')
        .send(body)
        .expect(200)
        .expect(authority);

      expect(authorities.update).toHaveBeenCalledWith(10, body);
    });

    it('rejects an invalid update ID', async () => {
      await request(app.getHttpServer())
        .put('/local-authorities/invalid')
        .send({ nameEn: 'Updated' })
        .expect(400);

      expect(authorities.update).not.toHaveBeenCalled();
    });
  });
});
