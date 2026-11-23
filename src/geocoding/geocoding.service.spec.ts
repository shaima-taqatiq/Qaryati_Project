import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { VillageService } from '../village/services/village.service';
import { GEOCODING_PROVIDER } from './geocoding-provider';
import { GEOCODING_CONFIG } from './geocoding.config';
import { GeocodingService } from './geocoding.service';

describe('GeocodingService', () => {
  const findOne = jest.fn();
  const lookup = jest.fn();
  let service: GeocodingService;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ providers: [
      GeocodingService, { provide: GEOCODING_CONFIG, useValue: null }, { provide: VillageService, useValue: { findOne } },
      { provide: GEOCODING_PROVIDER, useValue: { lookup } },
    ] }).compile();
    service = module.get(GeocodingService);
  });
  beforeEach(() => jest.clearAllMocks());
  it('resolves village input on the server before calling the selected provider', async () => {
    const names = { nameAr: 'قرية', nameEn: null, governorate: { nameAr: 'محافظة', nameEn: 'District' } };
    findOne.mockResolvedValueOnce({ id: 7, slug: 'fixture', ...names });
    const result = { provider: 'fixture', attribution: { text: 'Fixture', url: 'https://example.test' }, candidates: [] };
    lookup.mockResolvedValueOnce(result);
    expect(await service.lookupVillage(7)).toBe(result);
    expect(findOne).toHaveBeenCalledWith(7);
    expect(lookup).toHaveBeenCalledWith(names, expect.any(Number));
  });
  it('bounds village loading and never starts a late provider call', async () => {
    jest.useFakeTimers();
    try {
      let finish!: (value: unknown) => void;
      findOne.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
      const failure = expect(service.lookupVillage(7)).rejects.toMatchObject({ reason: 'deadline' });
      await jest.advanceTimersByTimeAsync(7000);
      await failure;
      finish({});
      await Promise.resolve();
      expect(lookup).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
  it('passes only the remaining budget to the provider after a slow village read', async () => {
    jest.useFakeTimers();
    try {
      const names = { nameAr: 'Village', nameEn: null, governorate: { nameAr: 'District', nameEn: 'District' } };
      findOne.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(names), 5200)));
      let remaining: number | undefined;
      lookup.mockImplementationOnce((_names, deadline: number) => {
        remaining = deadline - performance.now();
        return new Promise(() => {});
      });
      const failure = expect(service.lookupVillage(7)).rejects.toMatchObject({ reason: 'deadline' });
      await jest.advanceTimersByTimeAsync(5200);
      expect(remaining).toBe(1800);
      await jest.advanceTimersByTimeAsync(1800);
      await failure;
    } finally {
      jest.useRealTimers();
    }
  });
  it('preserves a missing village error and skips the provider', async () => {
    findOne.mockRejectedValueOnce(new NotFoundException());
    await expect(service.lookupVillage(9)).rejects.toMatchObject({ status: 404 });
    expect(lookup).not.toHaveBeenCalled();
  });
});
