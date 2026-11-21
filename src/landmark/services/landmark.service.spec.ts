import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Role } from '../../common/auth/role.enum';
import { DataStatus } from '../../common/verification/data-status.enum';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkService } from './landmark.service';

describe('LandmarkService', () => {
  const repository = { findOneBy: jest.fn() };
  let service: LandmarkService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [LandmarkService, { provide: getRepositoryToken(Landmark), useValue: repository }],
    }).compile();
    service = module.get(LandmarkService);
  });

  it.each(Object.values(Role))('scopes the lookup for %s', async (role) => {
    repository.findOneBy.mockResolvedValue(null);
    await expect(service.findOne(2, 5, role)).rejects.toMatchObject({ status: 404 });
    expect(repository.findOneBy).toHaveBeenCalledWith(role === Role.VIEWER
      ? { villageId: 2, id: 5, dataStatus: DataStatus.VERIFIED } : { villageId: 2, id: 5 });
  });

  it('maps zero and nullable coordinates independently', async () => {
    repository.findOneBy.mockResolvedValue({
      villageId: 2, id: 5, sourceId: 4, version: 0, createdBy: null, verifiedBy: null,
      latitude: '0.000000', longitude: null,
    });
    expect(await service.findOne(2, 5, Role.ADMIN)).toMatchObject({
      latitude: 0, longitude: null, sourceId: 4, version: 0,
    });
  });
});
