import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataStatus } from '../../common/verification/data-status.enum';
import { Role } from '../../common/auth/role.enum';
import { CulturalElementController } from '../controllers/cultural-element.controller';
import { CulturalElementCategory } from '../entities/cultural-element-category.enum';
import { CulturalElement } from '../entities/cultural-element.entity';
import { CulturalElementService } from './cultural-element.service';

describe('Cultural element detail', () => {
  const row: CulturalElement = {
    villageId: 2, id: 3, name: 'Embroidery', category: CulturalElementCategory.CRAFT,
    sourceId: 4, description: null, dataStatus: DataStatus.PENDING, version: 0,
    createdAt: new Date(0), updatedAt: new Date(0), createdBy: null, verifiedBy: null, verifiedAt: null,
  };
  const findOneBy = jest.fn();
  let service: CulturalElementService;
  let controller: CulturalElementController;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CulturalElementController],
      providers: [CulturalElementService, { provide: getRepositoryToken(CulturalElement), useValue: { findOneBy } }],
    }).compile();
    service = module.get(CulturalElementService);
    controller = module.get(CulturalElementController);
  });

  beforeEach(() => findOneBy.mockReset());

  describe.each(Object.values(Role))('%s lookup', role => {
    it.each(Object.values(DataStatus))('applies visibility to %s', async dataStatus => {
      const record = { ...row, dataStatus };
      findOneBy.mockImplementation(where =>
        Object.entries(where).every(([k, v]) => record[k as keyof CulturalElement] === v)
          ? { ...record, internal: 'private' } : null);
      const response = service.findOne(2, 3, role);
      if (role === Role.VIEWER && dataStatus !== DataStatus.VERIFIED) {
        await expect(response).rejects.toMatchObject({ status: 404 });
      } else {
        await expect(response).resolves.toEqual(record);
      }
      expect(findOneBy).toHaveBeenCalledWith({
        villageId: 2, id: 3, ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }),
      });
    });
  });

  it.each([[9, 3], [2, 9]])('returns 404 for absent scope %i/%i', async (villageId, id) => {
    findOneBy.mockResolvedValueOnce(null);
    await expect(service.findOne(villageId, id, Role.ADMIN)).rejects.toMatchObject({ status: 404 });
    expect(findOneBy).toHaveBeenCalledWith({ villageId, id });
  });

  it.each(['0', '-1', '1.5', '1e2', 'abc', '9007199254740992'])('rejects invalid ID %s before querying', id => {
    const req = { user: { role: Role.ADMIN } };
    expect(() => controller.findOne(id, '3', req)).toThrow('villageId');
    expect(() => controller.findOne('2', id, req)).toThrow('elementId');
    expect(findOneBy).not.toHaveBeenCalled();
  });

  it('accepts the largest safe ID', async () => {
    const id = Number.MAX_SAFE_INTEGER;
    findOneBy.mockResolvedValueOnce({ ...row, id });
    await expect(controller.findOne('2', String(id), { user: { role: Role.ADMIN } })).resolves.toEqual({ ...row, id });
  });

  it.each(['id', 'villageId', 'sourceId', 'createdBy', 'verifiedBy', 'version'])('refuses unsafe %s metadata', async field => {
    findOneBy.mockResolvedValueOnce({ ...row, [field]: Number.MAX_SAFE_INTEGER + 1 });
    await expect(service.findOne(2, 3, Role.ADMIN)).rejects.toThrow(RangeError);
  });
});
