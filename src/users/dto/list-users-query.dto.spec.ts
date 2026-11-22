import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  ListUsersQueryDto,
  MAX_USER_LIST_OFFSET,
} from './list-users-query.dto';
const errors = (input: object) =>
  validateSync(plainToInstance(ListUsersQueryDto, input), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
describe('Strict paginated user query', () => {
  it('supplies bounded defaults and preserves a strict false filter', () => {
    expect(plainToInstance(ListUsersQueryDto, {})).toMatchObject({
      page: 1,
      size: 20,
      sort: 'createdAt,desc',
    });
    const dto = plainToInstance(ListUsersQueryDto, {
      enabled: 'false',
      q: '  needle  ',
      page: '2',
      size: '100',
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto).toMatchObject({
      enabled: false,
      q: 'needle',
      page: 2,
      size: 100,
    });
  });
  it.each([
    { page: '0' },
    { page: '-1' },
    { page: '1.5' },
    { page: '1e2' },
    { page: '0x10' },
    { page: '9007199254740992' },
    { page: '9007199254740991' },
    { page: '1000002', size: '1' },
    { size: '0' },
    { size: '101' },
    { size: ['1', '2'] },
    { page: ['1', '1'] },
    { enabled: '1' },
    { enabled: 'TRUE' },
    { enabled: true },
    { enabled: ['true', 'false'] },
    { role: 'ROOT' },
    { role: ['ADMIN', 'VIEWER'] },
    { q: '   ' },
    { q: 'a'.repeat(151) },
    { q: ['a', 'b'] },
    { sort: 'id,asc\n' },
    { sort: 'id,ASC' },
    { sort: 'passwordHash,asc' },
    { sort: 'id,asc;DROP TABLE app_user' },
    { sort: 'id,asc,email,desc' },
    { sort: ['id,asc'] },
    { unexpected: 'value' },
    { page: null },
    { q: null },
  ])('rejects invalid query %j', (input) => {
    expect(errors(input)).not.toEqual([]);
  });
  it.each(['createdAt', 'username', 'email', 'id'])(
    'accepts only the defined directions for %s',
    (field) => {
      for (const direction of ['asc', 'desc'])
        expect(errors({ sort: `${field},${direction}` })).toEqual([]);
    },
  );
  it('accepts the exact maximum offset and rejects the next record', () => {
    expect(
      errors({ page: String(MAX_USER_LIST_OFFSET + 1), size: '1' }),
    ).toEqual([]);
    expect(
      errors({ page: String(MAX_USER_LIST_OFFSET + 2), size: '1' }),
    ).not.toEqual([]);
    expect(errors({ page: '50001', size: '20' })).toEqual([]);
    expect(errors({ page: '50002', size: '20' })).not.toEqual([]);
  });
});
