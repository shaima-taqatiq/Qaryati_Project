import { Test } from '@nestjs/testing';
import { AuditService } from '../../audit/audit.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Source, SourceType } from '../entities/source.entity';
import { SourceService } from './source.service';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';

describe('SourceService', () => {
  const manager = { create: jest.fn(), save: jest.fn() };
  const repository = {
    findOneBy: jest.fn(), findAndCount: jest.fn(),
    manager: { transaction: jest.fn((work) => work(manager)) },
  };
  const audit = { record: jest.fn() };
  let service: SourceService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        SourceService, { provide: getRepositoryToken(Source), useValue: repository },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(SourceService);
  });

  it('attributes and audits creation through the transaction manager', async () => {
    const dto = { title: 'Atlas', sourceType: SourceType.BOOK };
    const entity = { ...dto, createdBy: '2', author: null, publisher: null, url: null, publicationYear: null };
    manager.create.mockReturnValue(entity);
    manager.save.mockResolvedValue({ ...entity, id: 8, version: 1, createdAt: new Date(), updatedAt: new Date() });
    const result = await service.create(dto, '2');
    expect(manager.create).toHaveBeenCalledWith(Source, entity);
    expect(manager.save).toHaveBeenCalledWith(entity);
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({
      action: 'CREATE', entityType: 'Source', entityId: '8', userId: '2', newValue: result,
    }));
    expect(result).not.toHaveProperty('createdBy');
  });

  it('maps bibliographic metadata and preserves nullable fields', async () => {
    const metadata = {
      id: 7, title: 'Village history', sourceType: SourceType.BOOK,
      author: null, publisher: 'Archive', publicationYear: 1990, url: null,
      createdAt: new Date(0), updatedAt: new Date(0), version: 0,
    };
    repository.findOneBy.mockResolvedValue({ ...metadata, createdBy: '3' });
    expect(await service.findOne(7)).toEqual(metadata);
    expect(repository.findOneBy).toHaveBeenCalledWith({ id: 7 });
  });

  it('returns the largest safe generated ID exactly', async () => {
    manager.save.mockResolvedValue({ id: '9007199254740991' });
    const result = await service.create({ title: 'Atlas', sourceType: SourceType.BOOK }, '2');
    expect(result.id).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each(['9007199254740992', '9007199254740993', '0', '-1'])(
    'rejects generated ID %s inside the transaction before auditing',
    async (id) => {
      manager.save.mockResolvedValue({ id });
      await expect(service.create({ title: 'Atlas', sourceType: SourceType.BOOK }, '2'))
        .rejects.toThrow(RangeError);
      expect(repository.manager.transaction).toHaveBeenCalledTimes(1);
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('reports a missing source', async () => {
    repository.findOneBy.mockResolvedValue(null);
    await expect(service.findOne(8)).rejects.toBeInstanceOf(ResourceNotFoundException);
  });

  it('pages filtered sources with stable sorting and maps the results', async () => {
    repository.findAndCount.mockResolvedValue([[{ id: 4, title: 'Atlas', createdBy: '2' }], 3]);
    const page = await service.findAll({
      page: 2, size: 2, sort: 'title,desc', sourceType: SourceType.BOOK,
    });
    expect(repository.findAndCount).toHaveBeenCalledWith({
      where: { sourceType: SourceType.BOOK }, order: { title: 'DESC', id: 'ASC' },
      skip: 2, take: 2,
    });
    expect(page).toMatchObject({
      content: [{ id: 4, title: 'Atlas' }], page: 2, size: 2, totalElements: 3, totalPages: 2,
    });
    expect(page.content[0]).not.toHaveProperty('createdBy');
  });
});
