import 'reflect-metadata';
import {

  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { Role } from '../../common/auth/role.enum';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { SourceController } from './source.controller';

const proto = SourceController.prototype;

const meta = <T>(key: string, name: keyof SourceController): T =>
  Reflect.getMetadata(key, proto[name]) as T;

describe('SourceController routing and authorization', () => {
  it('serves sources under the expected route', () => {
    expect(Reflect.getMetadata(PATH_METADATA, SourceController)).toBe(
      'api/v1/sources',
    );
  });

  it.each([
    ['findAll', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['findOne', RequestMethod.GET, ':id'],
    ['update', RequestMethod.PUT, ':id'],
  ] as const)('%s is routed to %s %s', (name, method, path) => {
    expect(meta<number>(METHOD_METADATA, name)).toBe(method);
    expect(meta<string>(PATH_METADATA, name)).toBe(path);
  });

  it('assigns the expected roles to each endpoint', () => {
    const readers = [Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER];
    const writers = [Role.ADMIN, Role.EDITOR];

    expect(meta<Role[]>(ROLES_KEY, 'findAll')).toEqual(readers);
    expect(meta<Role[]>(ROLES_KEY, 'findOne')).toEqual(readers);
    expect(meta<Role[]>(ROLES_KEY, 'create')).toEqual(writers);
    expect(meta<Role[]>(ROLES_KEY, 'update')).toEqual(writers);
  });
});

describe('SourceController service forwarding', () => {
  const service = {
    create: jest.fn(),
    update: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
  };

  let controller: SourceController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new SourceController(service as never);
  });

  it('forwards create data and authenticated user ID and sets Location', async () => {
    const dto = { title: 'Atlas' };
    const source = { id: 5, title: 'Atlas' };
    const response = { setHeader: jest.fn() };

    service.create.mockResolvedValue(source);

    await expect(
      controller.create(dto as never, { user: { id: '9' } }, response as never),
    ).resolves.toBe(source);

    expect(service.create).toHaveBeenCalledWith(dto, '9');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Location',
      '/api/v1/sources/5',
    );
  });

  it('forwards list query', async () => {
    const query = { page: 1, size: 10 };

    await controller.findAll(query as never);

    expect(service.findAll).toHaveBeenCalledWith(query);
  });

  it('forwards a valid ID for a single source', async () => {
    await controller.findOne('7');

    expect(service.findOne).toHaveBeenCalledWith(7);
  });

  it('forwards update ID, DTO, and authenticated user ID', async () => {
    const dto = { title: 'Updated Atlas', version: 0 };

    await controller.update('7', dto as never, { user: { id: '9' } });

    expect(service.update).toHaveBeenCalledWith(7, dto, '9');
  });
});

describe('SourceController ID validation', () => {
  const controller = new SourceController({} as never);

  it.each(['0', '-1', '1.5', 'abc', '9007199254740992', ''])(
    'rejects invalid source ID: %s',
    value => {
      expect(() => controller.findOne(value)).toThrow();
    },
  );

  it('does not call update when the source ID is invalid', () => {
    const service = { update: jest.fn() };
    const controller = new SourceController(service as never);

    expect(() =>
      controller.update('9007199254740992', {} as never, {
        user: { id: '9' },
      }),
    ).toThrow();

    expect(service.update).not.toHaveBeenCalled();
  });
});
