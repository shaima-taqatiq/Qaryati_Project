import { Test } from '@nestjs/testing';
import { GeocodingController } from './geocoding.controller';
import { GeocodingService } from './geocoding.service';

describe('GeocodingController', () => {
  const lookupVillage = jest.fn();
  let controller: GeocodingController;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [GeocodingController],
      providers: [{ provide: GeocodingService, useValue: { lookupVillage } }],
    }).compile();
    controller = module.get(GeocodingController);
  });

  it('returns only the public response fields', async () => {
    const point = { label: 'Village', latitude: 31.5, longitude: 35 };
    const attribution = { text: 'Fixture', url: 'https://example.test/credits' };
    lookupVillage.mockResolvedValueOnce({
      provider: 'fixture', attribution: { ...attribution, internal: true },
      candidates: [{ ...point, raw: 'internal' }], searchUrl: 'internal',
    });
    await expect(controller.candidates(17)).resolves.toEqual({
      villageId: 17, provider: 'fixture', attribution, candidates: [point],
    });
    expect(lookupVillage).toHaveBeenCalledWith(17);
  });
});
