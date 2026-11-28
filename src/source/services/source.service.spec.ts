import { Test } from '@nestjs/testing';
import { requestContext } from '../../common/context/request-context';
import { AuditService } from '../../audit/audit.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Source, SourceType } from '../entities/source.entity';
import { SourceService } from './source.service';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';

describe('SourceService', () => {
  const updates = { findOneBy: jest.fn(), update: jest.fn(), findOneByOrFail: jest.fn() };
  const manager = { create: jest.fn(), save: jest.fn(), getRepository: () => updates };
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

  const old = {
    id: 7, version: 0, title: 'Old', sourceType: SourceType.BOOK, author: 'Author',
    publisher: 'Archive', publicationYear: 2000, url: 'https://example.org',
    createdAt: new Date(0), updatedAt: new Date(0),
  };
  const replacement = { title: 'New', sourceType: SourceType.ARTICLE, author: null, version: 0 };

  it('replaces metadata with a guarded update and audits both snapshots', async () => {
    const fields = {
      title: 'New', sourceType: SourceType.ARTICLE, author: null, publisher: null,
      publicationYear: null, url: null, version: 1,
    };
    const next = { ...old, ...fields, updatedAt: new Date(1) };
    updates.findOneBy.mockResolvedValue(old);
    updates.update.mockResolvedValue({ affected: 1 });
    updates.findOneByOrFail.mockResolvedValue(next);
    expect(await service.update(7, replacement, '2')).toEqual(next);
    expect(updates.update).toHaveBeenCalledWith({ id: 7, version: 0 }, {
      ...fields, updatedAt: expect.any(Function),
    });
    expect(audit.record).toHaveBeenCalledWith(manager, expect.objectContaining({
      action: 'UPDATE', oldValue: old, newValue: next, entityId: '7', userId: '2',
    }));
  });

  it('rejects a lost version race before auditing', async () => {
    updates.findOneBy.mockResolvedValue(old);
    updates.update.mockResolvedValue({ affected: 0 });
    await expect(service.update(7, replacement, '2')).rejects.toMatchObject({ status: 409 });
    expect(audit.record).not.toHaveBeenCalled();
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

  describe('SourceService additional coverage', () => {
  it('rejects an outdated version before executing the update', async () => {
    updates.findOneBy.mockResolvedValue(old);

    await expect(
      service.update(7, { ...replacement, version: 1 }, '2'),
    ).rejects.toMatchObject({ status: 409 });

    expect(updates.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects updating a source that does not exist', async () => {
    updates.findOneBy.mockResolvedValue(null);

    await expect(
      service.update(99, replacement, '2'),
    ).rejects.toBeInstanceOf(ResourceNotFoundException);

    expect(updates.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('includes the request ID in the creation audit record', async () => {
    const dto = { title: 'Atlas', sourceType: SourceType.BOOK };
    const entity = {
      ...dto,
      createdBy: '2',
      author: null,
      publisher: null,
      url: null,
      publicationYear: null,
    };
    const saved = {
      ...entity,
      id: 8,
      version: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    manager.create.mockReturnValue(entity);
    manager.save.mockResolvedValue(saved);

    await requestContext.run({ requestId: 'source-create-123' }, async () => {
      await service.create(dto, '2');
    });

    expect(audit.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ requestId: 'source-create-123' }),
    );
  });

  it('includes the request ID in the update audit record', async () => {
    const next = { ...old, ...replacement, version: 1, updatedAt: new Date(1) };

    updates.findOneBy.mockResolvedValue(old);
    updates.update.mockResolvedValue({ affected: 1 });
    updates.findOneByOrFail.mockResolvedValue(next);

    await requestContext.run({ requestId: 'source-update-123' }, async () => {
      await service.update(7, replacement, '2');
    });

    expect(audit.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ requestId: 'source-update-123' }),
    );
  });

  it('rejects a request ID longer than 64 characters before starting a transaction', async () => {
    await requestContext.run({ requestId: 'a'.repeat(65) }, async () => {
      await expect(
        service.create(
          { title: 'Atlas', sourceType: SourceType.BOOK },
          '2',
        ),
      ).rejects.toMatchObject({ status: 400 });
    });

    expect(repository.manager.transaction).not.toHaveBeenCalled();
  });

  it.each([
    'name,asc',
    'id,sideways',
    'title,asc,extra',
    ',asc',
    'publicationYear,desc,extra',
  ])('rejects invalid sort expression: %s', async (sort) => {
    await expect(
      service.findAll({ page: 1, size: 10, sort }),
    ).rejects.toMatchObject({ status: 400 });

    expect(repository.findAndCount).not.toHaveBeenCalled();
  });

  it('rejects a page offset outside the safe integer range', async () => {
    await expect(
      service.findAll({
        page: Number.MAX_SAFE_INTEGER,
        size: 100,
      }),
    ).rejects.toMatchObject({ status: 400 });

    expect(repository.findAndCount).not.toHaveBeenCalled();
  });

  it('returns an empty page with zero total pages', async () => {
    repository.findAndCount.mockResolvedValue([[], 0]);

    await expect(
      service.findAll({ page: 1, size: 20 }),
    ).resolves.toEqual({
      content: [],
      page: 1,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
  });

  it('propagates an audit failure during creation', async () => {
    const entity = {
      title: 'Atlas',
      sourceType: SourceType.BOOK,
      author: null,
      publisher: null,
      publicationYear: null,
      url: null,
      createdBy: '2',
    };

    manager.create.mockReturnValue(entity);
    manager.save.mockResolvedValue({
      ...entity,
      id: 8,
      version: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    audit.record.mockRejectedValue(new Error('Audit database failure'));

    await expect(
      service.create(
        { title: 'Atlas', sourceType: SourceType.BOOK },
        '2',
      ),
    ).rejects.toThrow('Audit database failure');
  });
});
});
