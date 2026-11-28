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

    expect(await validate(dto)).not.toHaveLength(0);
  });

  it('should accept valid pagination values', async () => {
    const dto = plainToInstance(PageQueryDto, {
      page: '1',
      size: '20',
      sort: 'name,asc',
    });

    expect(await validate(dto)).toHaveLength(0);
  });

  it('preserves default pagination', async () => {
    const dto = plainToInstance(PageQueryDto, {});

    expect(dto.page).toBe(1);
    expect(dto.size).toBe(20);
    expect(await validate(dto)).toHaveLength(0);
  });

  it.each([
    '0',
    '-1',
    '1.5',
    '1e3',
    '0x10',
    '9007199254740992',
    '1.00000000000000001',
    '',
    ' ',
    true,
    [],
    {},
  ])('rejects invalid page %p', async (page) => {
    const dto = plainToInstance(PageQueryDto, { page });
    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'page')).toBe(true);
  });

  it.each(['0', '-1', '101', '1.5', '1e1', '0x10', '', true, [], {}])(
    'rejects invalid size %p',
    async (size) => {
      const dto = plainToInstance(PageQueryDto, { size });
      const errors = await validate(dto);

      expect(errors.some((e) => e.property === 'size')).toBe(true);
    },
  );

  it('rejects an unsafe calculated offset', async () => {
    const dto = plainToInstance(PageQueryDto, {
      page: String(Number.MAX_SAFE_INTEGER),
      size: '100',
    });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'page')).toBe(true);
  });

  it('accepts a safe calculated offset', async () => {
    const dto = plainToInstance(PageQueryDto, {
      page: '100000',
      size: '100',
    });

    expect(await validate(dto)).toHaveLength(0);
  });

  it('accepts the maximum allowed page size', async () => {
    const dto = plainToInstance(PageQueryDto, {
      page: '1',
      size: '100',
    });

    expect(await validate(dto)).toHaveLength(0);
  });
});
