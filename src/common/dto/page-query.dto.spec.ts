import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PageQueryDto } from './page-query.dto';

describe('PageQueryDto', () => {
  it('should transform page and size to numbers', () => {
    const dto = plainToInstance(PageQueryDto, {
      page: '2',
      size: '50',
      sort: 'name,asc',
    });

    expect(dto.page).toBe(2);
    expect(dto.size).toBe(50);
    expect(dto.sort).toBe('name,asc');
  });

  it('should reject invalid page and size', async () => {
    const dto = plainToInstance(PageQueryDto, {
      page: '0',
      size: '101',
    });

    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
  });

  it('should accept valid pagination values', async () => {
    const dto = plainToInstance(PageQueryDto, {
      page: '1',
      size: '20',
      sort: 'name,asc',
    });

    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
  });
});