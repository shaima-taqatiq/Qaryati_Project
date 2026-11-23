import { plainToInstance } from 'class-transformer';
import { UsersService } from './users.service';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
describe('UsersService paginated reads', () => {
  const builder: any = {};
  const repository: any = { createQueryBuilder: jest.fn(() => builder) };
  const service = new UsersService(
    repository,
    {} as never,
    {} as never,
    { revokeAllWithin: jest.fn().mockResolvedValue(undefined) } as never,
  );
  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of [
      'addSelect',
      'andWhere',
      'orderBy',
      'addOrderBy',
      'skip',
      'take',
    ])
      builder[key] = jest.fn(() => builder);
    builder.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
  });
  it('uses exact ID projection, server-side limits and the existing empty-page contract', async () => {
    expect(await service.findPaginated(new ListUsersQueryDto())).toEqual({
      content: [],
      page: 1,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    expect(builder.addSelect).toHaveBeenCalledWith(
      '"user"."id"::text',
      'user_id',
    );
    expect(builder.orderBy).toHaveBeenCalledWith('user.createdAt', 'DESC');
    expect(builder.addOrderBy).toHaveBeenCalledWith('user.id', 'DESC');
    expect(builder.skip).toHaveBeenCalledWith(0);
    expect(builder.take).toHaveBeenCalledWith(20);
  });
  it('filters false explicitly and binds escaped grouped search without exposing extra fields', async () => {
    builder.getManyAndCount.mockResolvedValue([
      [
        {
          id: '9007199254740993',
          username: 'safe',
          email: 'safe@example.test',
          role: 'VIEWER',
          enabled: false,
          createdAt: new Date(0),
          passwordHash: 'synthetic-hash',
          credentials: { token: 'synthetic-token' },
        },
      ],
      3,
    ]);
    const dto = plainToInstance(ListUsersQueryDto, {
      page: '2',
      size: '2',
      role: 'VIEWER',
      enabled: 'false',
      q: '%_\\',
      sort: 'id,asc',
    });
    const result = await service.findPaginated(dto);
    expect(builder.andWhere).toHaveBeenCalledWith('user.role = :role', {
      role: 'VIEWER',
    });
    expect(builder.andWhere).toHaveBeenCalledWith('user.enabled = :enabled', {
      enabled: false,
    });
    const group = builder.andWhere.mock.calls[2][0];
    const part = {
      where: jest.fn().mockReturnThis(),
      orWhere: jest.fn().mockReturnThis(),
    };
    group.whereFactory(part);
    expect(part.where).toHaveBeenCalledWith('user.username ILIKE :search', {
      search: '%\\%\\_\\\\%',
    });
    expect(part.orWhere).toHaveBeenCalledWith('user.email ILIKE :search', {
      search: '%\\%\\_\\\\%',
    });
    expect(builder.skip).toHaveBeenCalledWith(2);
    expect(result).toMatchObject({
      page: 2,
      size: 2,
      totalElements: 3,
      totalPages: 2,
    });
    expect(Object.keys(result.content[0]).sort()).toEqual(
      ['id', 'username', 'email', 'role', 'enabled', 'createdAt'].sort(),
    );
    expect(result.content[0].id).toBe('9007199254740993');
  });
  it.each(['createdAt', 'username', 'email', 'id'])(
    'maps %s using the fixed column allowlist',
    async (field) => {
      for (const direction of ['asc', 'desc']) {
        builder.addOrderBy.mockClear();
        await service.findPaginated(
          plainToInstance(ListUsersQueryDto, { sort: `${field},${direction}` }),
        );
        expect(builder.orderBy).toHaveBeenLastCalledWith(
          `user.${field}`,
          direction.toUpperCase(),
        );
        if (field === 'id') expect(builder.addOrderBy).not.toHaveBeenCalled();
        else
          expect(builder.addOrderBy).toHaveBeenCalledWith(
            'user.id',
            direction.toUpperCase(),
          );
      }
    },
  );
  it.each([
    { sort: 'id;drop,asc' },
    { page: 1000002, size: 1 },
    { size: 101 },
    { q: ['a'] },
    { unexpected: 'value' },
  ])('rejects invalid direct service input before SQL: %j', async (input) => {
    await expect(
      service.findPaginated(Object.assign(new ListUsersQueryDto(), input)),
    ).rejects.toMatchObject({ status: 400 });
    expect(repository.createQueryBuilder).not.toHaveBeenCalled();
  });
});
