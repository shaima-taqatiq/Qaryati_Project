import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Role } from '../../common/auth/role.enum';
import { DataStatus } from '../../common/verification/data-status.enum';
import { VillageFacade } from '../../village/facades/village.facade';
import { LandmarkType } from '../entities/landmark-type.enum';
import { Landmark } from '../entities/landmark.entity';
import { LandmarkService } from './landmark.service';

describe('LandmarkService', () => {
  const repository = { findOneBy: jest.fn(), findAndCount: jest.fn() };
  const villages = { assertExists: jest.fn() };
  let service: LandmarkService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [LandmarkService, { provide: VillageFacade, useValue: villages }, { provide: getRepositoryToken(Landmark), useValue: repository }],
    }).compile();
    service = module.get(LandmarkService);
  });

  it.each(Object.values(Role))('scopes the lookup for %s', async (role) => {
    repository.findOneBy.mockResolvedValue(null);
    await expect(service.findOne(2, 5, role)).rejects.toMatchObject({ status: 404 });
    expect(repository.findOneBy).toHaveBeenCalledWith(role === Role.VIEWER
      ? { villageId: 2, id: 5, dataStatus: DataStatus.VERIFIED } : { villageId: 2, id: 5 });
  });

  it.each(Object.values(Role))('scopes list results and counts for %s', async role => {
    repository.findAndCount.mockResolvedValue([[], 3]);
    const result = await service.findAll(3, { page: 2, size: 2, sort: 'name,desc', landmarkType: LandmarkType.SPRING }, role);
    expect(villages.assertExists).toHaveBeenCalledWith(3);
    expect(repository.findAndCount).toHaveBeenCalledWith({
      where: { villageId: 3, landmarkType: LandmarkType.SPRING, ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }) },
      order: { name: 'DESC', id: 'ASC' }, skip: 2, take: 2,
    });
    expect(result).toEqual({ content: [], page: 2, size: 2, totalElements: 3, totalPages: 2 });
  });

  it('intersects a viewer status filter with verified-only access', async () => {
    const page = await service.findAll(3, { page: 1, size: 20, dataStatus: DataStatus.REJECTED }, Role.VIEWER);
    expect(villages.assertExists).toHaveBeenCalledWith(3);
    expect(repository.findAndCount).not.toHaveBeenCalled();
    expect(page.totalElements).toBe(0);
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
