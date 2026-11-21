import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Source, SourceType } from '../entities/source.entity';
import { SourceService } from './source.service';
import { ResourceNotFoundException } from '../../common/errors/exceptions/resource-not-found.exception';

describe('SourceService', () => {
  const repository = { findOneBy: jest.fn(), findAndCount: jest.fn() };
  let service: SourceService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [SourceService, { provide: getRepositoryToken(Source), useValue: repository }],
    }).compile();
    service = module.get(SourceService);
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
