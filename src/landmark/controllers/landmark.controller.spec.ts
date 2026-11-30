import 'reflect-metadata';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { Role } from '../../common/auth/role.enum';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { LandmarkController } from './landmark.controller';

const proto = LandmarkController.prototype;

const meta = <T>(key: string, name: keyof LandmarkController): T =>
  Reflect.getMetadata(key, proto[name]) as T;

describe('LandmarkController routing and authorization', () => {
  it('serves landmarks under the expected route', () => {
    expect(Reflect.getMetadata(PATH_METADATA, LandmarkController)).toBe(
      'api/v1/villages/:villageId/landmarks',
    );
  });

  it.each([
    ['findAll', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['update', RequestMethod.PUT, ':landmarkId'],
    ['delete', RequestMethod.DELETE, ':landmarkId'],
    ['findOne', RequestMethod.GET, ':landmarkId'],
  ] as const)('%s is routed to %s %s', (name, method, path) => {
    expect(meta<number>(METHOD_METADATA, name)).toBe(method);
    expect(meta<string>(PATH_METADATA, name)).toBe(path);
  });

  it('delete responds with 204 No Content', () => {
    expect(meta<number>(HTTP_CODE_METADATA, 'delete')).toBe(204);
  });

  it('assigns the expected roles to each endpoint', () => {
    expect(meta<Role[]>(ROLES_KEY, 'findAll')).toEqual([
      Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER,
    ]);
    expect(meta<Role[]>(ROLES_KEY, 'findOne')).toEqual([
      Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER,
    ]);
    expect(meta<Role[]>(ROLES_KEY, 'create')).toEqual([
      Role.ADMIN, Role.EDITOR,
    ]);
    expect(meta<Role[]>(ROLES_KEY, 'update')).toEqual([
      Role.ADMIN, Role.EDITOR,
    ]);
    expect(meta<Role[]>(ROLES_KEY, 'delete')).toEqual([Role.ADMIN]);
  });

  it('does not allow EDITOR, VERIFIER, or VIEWER to delete landmarks', () => {
    const roles = meta<Role[]>(ROLES_KEY, 'delete');
    expect(roles).not.toContain(Role.EDITOR);
    expect(roles).not.toContain(Role.VERIFIER);
    expect(roles).not.toContain(Role.VIEWER);
  });
});

describe('LandmarkController service forwarding', () => {
  const service = {
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
  };

  let controller: LandmarkController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new LandmarkController(service as never);
  });

  it('forwards create data and authenticated user ID and sets Location', async () => {
    const dto = { name: 'Spring' };
    const landmark = { id: 5, villageId: 7 };
    service.create.mockResolvedValue(landmark);
    const response = { setHeader: jest.fn() };

    await expect(
      controller.create('7', dto as never, { user: { id: '9' } }, response as never),
    ).resolves.toBe(landmark);

    expect(service.create).toHaveBeenCalledWith(7, dto, '9');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Location',
      '/api/v1/villages/7/landmarks/5',
    );
  });

  it('forwards update IDs, DTO, and authenticated user ID', async () => {
    const dto = { name: 'Spring', version: 0 };

    await controller.update('7', '5', dto as never, { user: { id: '9' } });

    expect(service.update).toHaveBeenCalledWith(7, 5, dto, '9');
  });

  it('forwards delete IDs, version, and authenticated user ID', async () => {
    await controller.delete('7', '5', { version: 0 }, { user: { id: '9' } });

    expect(service.delete).toHaveBeenCalledWith(7, 5, 0, '9');
  });

  it('forwards list query and authenticated role', async () => {
    const query = { page: 1, size: 10 };

    await controller.findAll('7', query as never, { user: { role: Role.VIEWER } });

    expect(service.findAll).toHaveBeenCalledWith(7, query, Role.VIEWER);
  });

  it('forwards IDs and authenticated role for a single landmark', async () => {
    await controller.findOne('7', '5', { user: { role: Role.ADMIN } });

    expect(service.findOne).toHaveBeenCalledWith(7, 5, Role.ADMIN);
  });
});

describe('LandmarkController ID validation', () => {
  const controller = new LandmarkController({} as never);
  const request = { user: { id: '9', role: Role.ADMIN } };

  it.each(['0', '-1', '1.5', 'abc', '9007199254740992'])(
    'rejects invalid village ID: %s',
    value => {
      expect(() => controller.findOne(value, '5', request)).toThrow();
    },
  );

  it.each(['0', '-1', '1.5', 'abc', '9007199254740992'])(
    'rejects invalid landmark ID: %s',
    value => {
      expect(() => controller.findOne('7', value, request)).toThrow();
    },
  );
});
