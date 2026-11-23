import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuditService } from '../../audit/audit.service';
import { SourceFacade } from '../../source/facades/source.facade';
import { requestContext } from '../../common/context/request-context';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { CreateCulturalElementDto } from '../dto/create-cultural-element.dto';
import { UpdateCulturalElementDto } from '../dto/update-cultural-element.dto';
import { VillageFacade } from '../../village/facades/village.facade';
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
  const findAndCount = jest.fn();
  const villages = { assertExists: jest.fn() };
  const sources = { exists: jest.fn() };
  const audit = { record: jest.fn() };
  const updates = { delete: jest.fn(), findOneBy: jest.fn(), update: jest.fn(), existsBy: jest.fn(), findOneByOrFail: jest.fn() };
  const manager = { getRepository: () => updates, create: jest.fn((_entity, fields) => fields), save: jest.fn() };
  const transaction = jest.fn(work => work(manager));
  let service: CulturalElementService;
  let controller: CulturalElementController;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CulturalElementController],
      providers: [
        CulturalElementService, { provide: VillageFacade, useValue: villages },
        { provide: SourceFacade, useValue: sources }, { provide: AuditService, useValue: audit },
        { provide: getRepositoryToken(CulturalElement), useValue: { findOneBy, findAndCount, manager: { transaction } } },
      ],
    }).compile();
    service = module.get(CulturalElementService);
    controller = module.get(CulturalElementController);
  });

  beforeEach(() => findOneBy.mockReset());

  describe('create', () => {
    const input = { name: 'Weaving', category: CulturalElementCategory.CRAFT, sourceId: 4 };
    beforeEach(() => {
      jest.clearAllMocks();
      sources.exists.mockResolvedValue(true);
      manager.save.mockImplementation(async fields => ({ ...row, ...fields, id: '3' }));
    });

    it.each(Object.values(CulturalElementCategory))('creates and audits %s', async category => {
      const result = await requestContext.run({ requestId: 'trace' }, () => service.create(2, { ...input, category }, '7'));
      expect(result).toEqual({ ...row, ...input, category, createdBy: 7 });
      expect(villages.assertExists).toHaveBeenCalledWith(2);
      expect(sources.exists).toHaveBeenCalledWith(4);
      expect(audit.record).toHaveBeenCalledWith(manager, {
        action: 'CREATE', entityType: 'CulturalElement', entityId: '3', userId: '7',
        requestId: 'trace', oldValue: null, newValue: result,
      });
    });

    it('limits create to ADMIN and EDITOR', () => {
      expect(Reflect.getMetadata(ROLES_KEY, CulturalElementController.prototype.create)).toEqual([Role.ADMIN, Role.EDITOR]);
    });

    it.each([{ name: ' ' }, { name: 'x'.repeat(201) }, { name: 'a\0b' }, { description: 'a\0b' },
      { description: 7 }, { createdBy: 5 }, { dataStatus: DataStatus.VERIFIED }])(
      'rejects invalid text or managed metadata %#', async fields => {
        const dto = plainToInstance(CreateCulturalElementDto, { ...input, ...fields });
        expect((await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).length).toBeGreaterThan(0);
      });

    it('rejects a missing citation before writing', async () => {
      sources.exists.mockResolvedValueOnce(false);
      await expect(service.create(2, input, '7')).rejects.toMatchObject({ status: 422 });
      expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects unsafe generated IDs before auditing', async () => {
      manager.save.mockResolvedValueOnce({ ...row, id: '9007199254740993' });
      await expect(service.create(2, input, '7')).rejects.toThrow(RangeError);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('propagates audit failure from the transaction', async () => {
      audit.record.mockRejectedValueOnce(new Error('audit unavailable'));
      await expect(service.create(2, input, '7')).rejects.toThrow('audit unavailable');
    });
  });

  describe('update', () => {
    const dto = { category: row.category, name: row.name, sourceId: row.sourceId, version: 0 };
    beforeEach(() => { jest.clearAllMocks(); sources.exists.mockResolvedValue(true); });

    it.each(Object.values(DataStatus))('replaces editable fields of a %s element', async dataStatus => {
      const reviewed = dataStatus !== DataStatus.PENDING;
      const before = { ...row, description: 'Old', createdBy: 8, dataStatus,
        verifiedBy: reviewed ? 9 : null, verifiedAt: reviewed ? new Date(100) : null };
      const reset = dataStatus === DataStatus.VERIFIED ? { dataStatus: DataStatus.PENDING, verifiedAt: null, verifiedBy: null } : {};
      const after = { ...before, ...reset, description: null, version: 1, updatedAt: new Date(200) };
      updates.findOneBy.mockResolvedValueOnce(before);
      updates.update.mockResolvedValueOnce({ affected: 1 });
      updates.findOneByOrFail.mockResolvedValueOnce(after);
      const result = await requestContext.run({ requestId: 'edit' }, () => service.update(2, 3, dto, '7'));
      expect(result).toEqual(after);
      expect(updates.update).toHaveBeenCalledWith({ villageId: 2, id: 3, version: 0 }, {
        ...dto, ...reset, description: null, version: 1, updatedAt: expect.any(Function),
      });
      expect(audit.record).toHaveBeenCalledWith(manager, { entityType: 'CulturalElement', entityId: '3',
        action: 'UPDATE', userId: '7', requestId: 'edit', oldValue: before, newValue: after });
    });

    it.each([null, -1, 1.5, '0', 2 ** 53, undefined])('rejects invalid expected version %p', async version => {
      const errors = await validate(plainToInstance(UpdateCulturalElementDto, { ...dto, version }));
      expect(errors.map(e => e.property)).toContain('version');
    });

    it.each([[null, 404], [row, 422], [{ ...row, version: 1 }, 409]] as const)(
      'handles absent element, citation or stale version (%#)', async (current, status) => {
        sources.exists.mockResolvedValueOnce(false);
        updates.findOneBy.mockResolvedValueOnce(current);
        await expect(service.update(2, 3, dto, '7')).rejects.toMatchObject({ status });
        expect(updates.update).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      });

    it.each([[true, 409], [false, 404]] as const)('handles a lost conditional update (%s)', async (exists, status) => {
      updates.findOneBy.mockResolvedValueOnce(row);
      updates.update.mockResolvedValueOnce({ affected: 0 });
      updates.existsBy.mockResolvedValueOnce(exists);
      await expect(service.update(2, 3, dto, '7')).rejects.toMatchObject({ status });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('refuses version overflow', async () => {
      const version = Number.MAX_SAFE_INTEGER;
      updates.findOneBy.mockResolvedValueOnce({ ...row, version });
      await expect(service.update(2, 3, { ...dto, version }, '7')).rejects.toMatchObject({ status: 409 });
      expect(updates.update).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    beforeEach(() => jest.clearAllMocks());

    it.each(Object.values(DataStatus))('removes a %s record and audits its snapshot', async dataStatus => {
      const before = { ...row, dataStatus };
      updates.findOneBy.mockResolvedValueOnce(before);
      updates.delete.mockResolvedValueOnce({ affected: 1 });
      await requestContext.run({ requestId: 'delete-test' }, () => service.delete(2, 3, 0, '8'));
      expect(villages.assertExists).toHaveBeenCalledWith(2);
      expect(updates.findOneBy).toHaveBeenCalledWith({ villageId: 2, id: 3 });
      expect(updates.delete).toHaveBeenCalledWith({ villageId: 2, id: 3, version: 0 });
      expect(audit.record).toHaveBeenCalledWith(manager, { action: 'DELETE', entityType: 'CulturalElement',
        entityId: '3', userId: '8', requestId: 'delete-test', oldValue: before, newValue: null });
    });

    it.each([[true, 409], [false, 404]] as const)('handles a lost delete race (exists: %s)', async (exists, status) => {
      updates.findOneBy.mockResolvedValueOnce(row);
      updates.delete.mockResolvedValueOnce({ affected: 0 });
      updates.existsBy.mockResolvedValueOnce(exists);
      await expect(service.delete(2, 3, 0, '8')).rejects.toMatchObject({ status });
      expect(updates.existsBy).toHaveBeenCalledWith({ villageId: 2, id: 3 });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('propagates audit failure from the delete transaction', async () => {
      updates.findOneBy.mockResolvedValueOnce(row);
      updates.delete.mockResolvedValueOnce({ affected: 1 });
      audit.record.mockRejectedValueOnce(new Error('audit unavailable'));
      await expect(service.delete(2, 3, 0, '8')).rejects.toThrow('audit unavailable');
    });
  });

  describe('list', () => {
    beforeEach(() => { findAndCount.mockReset(); villages.assertExists.mockReset(); });

    it.each(Object.values(Role))('scopes rows and counts for %s', async role => {
      findAndCount.mockResolvedValue([[{ ...row, dataStatus: DataStatus.VERIFIED }], 5]);
      const page = await service.findAll(2, { page: 2, size: 2 }, role);
      expect(findAndCount).toHaveBeenCalledWith({
        where: { villageId: 2, ...(role === Role.VIEWER && { dataStatus: DataStatus.VERIFIED }) },
        skip: 2, take: 2, order: { id: 'ASC' },
      });
      expect(page).toEqual({ content: [{ ...row, dataStatus: DataStatus.VERIFIED }], page: 2, size: 2, totalElements: 5, totalPages: 3 });
    });

    it.each(['name', 'createdAt'])('combines exact filters and stable %s ordering', async field => {
      findAndCount.mockResolvedValue([[], 0]);
      const query = { page: 1, size: 20, category: row.category, dataStatus: row.dataStatus, sort: field + ',desc' };
      expect(await service.findAll(2, query, Role.ADMIN)).toEqual({ content: [], page: 1, size: 20, totalElements: 0, totalPages: 0 });
      expect(findAndCount).toHaveBeenCalledWith({
        where: { villageId: 2, category: row.category, dataStatus: row.dataStatus },
        order: { [field]: 'DESC', id: 'ASC' }, skip: 0, take: 20,
      });
    });

    it.each([DataStatus.PENDING, DataStatus.DISPUTED, DataStatus.REJECTED])('hides %s totals', async dataStatus => {
      expect(await service.findAll(2, { page: 3, size: 5, dataStatus }, Role.VIEWER))
        .toEqual({ content: [], page: 3, size: 5, totalElements: 0, totalPages: 0 });
      expect(villages.assertExists).toHaveBeenCalledWith(2);
      expect(findAndCount).not.toHaveBeenCalled();
    });

    it('reports a missing village even for a hidden filter', async () => {
      villages.assertExists.mockRejectedValueOnce(new NotFoundException());
      await expect(service.findAll(8, { page: 1, size: 1, dataStatus: DataStatus.REJECTED }, Role.VIEWER)).rejects.toMatchObject({ status: 404 });
      expect(findAndCount).not.toHaveBeenCalled();
    });

    it.each(['villageId', 'id,up', 'name,desc,asc', 'createdAt,'])('rejects sort %s', async sort => {
      await expect(service.findAll(2, { page: 1, size: 1, sort }, Role.ADMIN)).rejects.toMatchObject({ status: 400 });
      expect(findAndCount).not.toHaveBeenCalled();
    });
  });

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
