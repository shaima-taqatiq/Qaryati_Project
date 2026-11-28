import 'reflect-metadata';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { Role } from '../common/auth/role.enum';
import { ROLES_KEY } from '../common/auth/roles.decorator';
import { EconomicActivityController } from './economic-activity.controller';

const proto = EconomicActivityController.prototype;

const meta = <T>(key: string, name: keyof EconomicActivityController): T =>
  Reflect.getMetadata(key, proto[name]) as T;

describe('EconomicActivityController routing and authorization', () => {
  it('serves economic activities under the expected route', () => {
    expect(Reflect.getMetadata(PATH_METADATA, EconomicActivityController)).toBe(
      'api/v1/villages/:villageId/economic-activities',
    );
  });

  it.each([
    ['findAll', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['replace', RequestMethod.PUT, ':activityId'],
    ['remove', RequestMethod.DELETE, ':activityId'],
    ['findOne', RequestMethod.GET, ':activityId'],
  ] as const)('%s is routed to %s %s', (name, method, path) => {
    expect(meta<number>(METHOD_METADATA, name)).toBe(method);
    expect(meta<string>(PATH_METADATA, name)).toBe(path);
  });

  it('remove responds with 204 No Content', () => {
    expect(meta<number>(HTTP_CODE_METADATA, 'remove')).toBe(204);
  });

  it('assigns the expected roles to each endpoint', () => {
    const readers = [Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER];
    const writers = [Role.ADMIN, Role.EDITOR];

    expect(meta<Role[]>(ROLES_KEY, 'findAll')).toEqual(readers);
    expect(meta<Role[]>(ROLES_KEY, 'findOne')).toEqual(readers);
    expect(meta<Role[]>(ROLES_KEY, 'create')).toEqual(writers);
    expect(meta<Role[]>(ROLES_KEY, 'replace')).toEqual(writers);
    expect(meta<Role[]>(ROLES_KEY, 'remove')).toEqual([Role.ADMIN]);
  });
});

describe('EconomicActivityController service forwarding', () => {
  const service = {
    create: jest.fn(),
    replace: jest.fn(),
    remove: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
  };

  let controller: EconomicActivityController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new EconomicActivityController(service as never);
  });

  it('forwards create data and authenticated user ID', async () => {
    const dto = { name: 'Olives' };
    const activity = { id: 5, villageId: 7 };
    service.create.mockResolvedValue(activity);

    await expect(
      controller.create('7', dto as never, { user: { id: '9' } }),
    ).resolves.toBe(activity);

    expect(service.create).toHaveBeenCalledWith(7, dto, '9');
  });

  it('forwards replace IDs, DTO, and authenticated user ID', async () => {
    const dto = { name: 'Olives', version: 0 };

    await controller.replace('7', '5', dto as never, { user: { id: '9' } });

    expect(service.replace).toHaveBeenCalledWith(7, 5, dto, '9');
  });

  it('forwards remove IDs, version, and authenticated user ID', async () => {
    await controller.remove('7', '5', { version: 0 }, { user: { id: '9' } });

    expect(service.remove).toHaveBeenCalledWith(7, 5, 0, '9');
  });

  it('rejects a DELETE request body', () => {
    expect(() =>
      controller.remove('7', '5', { version: 0 }, {
        user: { id: '9' },
        body: {},
      }),
    ).toThrow('DELETE does not accept a request body');

    expect(service.remove).not.toHaveBeenCalled();
  });

  it('forwards list query', async () => {
    const query = { page: 1, size: 10 };

    await controller.findAll('7', query as never);

    expect(service.findAll).toHaveBeenCalledWith(7, query);
  });

  it('forwards IDs for a single economic activity', async () => {
    await controller.findOne('7', '5');

    expect(service.findOne).toHaveBeenCalledWith(7, 5);
  });
});

describe('EconomicActivityController ID validation', () => {
  const controller = new EconomicActivityController({} as never);

  it.each(['0', '-1', '1.5', 'abc', '9007199254740992'])(
    'rejects invalid village ID: %s',
    value => {
      expect(() => controller.findOne(value, '5')).toThrow();
    },
  );

  it.each(['0', '-1', '1.5', 'abc', '9007199254740992'])(
    'rejects invalid activity ID: %s',
    value => {
      expect(() => controller.findOne('7', value)).toThrow();
    },
  );
});
