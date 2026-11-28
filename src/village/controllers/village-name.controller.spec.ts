import 'reflect-metadata';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { Role } from '../../common/auth/role.enum';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { VillageNameController } from './village-name.controller';

const proto = VillageNameController.prototype;

const meta = <T>(key: string, name: keyof VillageNameController): T =>
  Reflect.getMetadata(key, proto[name]) as T;

describe('VillageNameController routing and authorization', () => {
  it('serves village names under the expected route', () => {
    expect(Reflect.getMetadata(PATH_METADATA, VillageNameController)).toBe(
      'api/v1/villages/:villageId/names',
    );
  });

  it.each([
    ['findAll', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['update', RequestMethod.PUT, ':nameId'],
    ['delete', RequestMethod.DELETE, ':nameId'],
  ] as const)('%s is routed to %s %s', (name, method, path) => {
    expect(meta<number>(METHOD_METADATA, name)).toBe(method);
    expect(meta<string>(PATH_METADATA, name)).toBe(path);
  });

  it('delete responds with 204 No Content', () => {
    expect(meta<number>(HTTP_CODE_METADATA, 'delete')).toBe(204);
  });

  it('assigns the expected roles to each endpoint', () => {
    expect(meta<Role[]>(ROLES_KEY, 'findAll')).toEqual([
      Role.ADMIN,
      Role.EDITOR,
      Role.VERIFIER,
      Role.VIEWER,
    ]);

    expect(meta<Role[]>(ROLES_KEY, 'create')).toEqual([
      Role.ADMIN,
      Role.EDITOR,
    ]);

    expect(meta<Role[]>(ROLES_KEY, 'update')).toEqual([
      Role.ADMIN,
      Role.EDITOR,
    ]);

    expect(meta<Role[]>(ROLES_KEY, 'delete')).toEqual([Role.ADMIN]);
  });

  it('does not allow EDITOR or VERIFIER to delete village names', () => {
    const roles = meta<Role[]>(ROLES_KEY, 'delete');

    expect(roles).not.toContain(Role.EDITOR);
    expect(roles).not.toContain(Role.VERIFIER);
    expect(roles).not.toContain(Role.VIEWER);
  });
});

describe('VillageNameController.delete', () => {
  it('forwards village ID, name ID, version, and authenticated user ID to the service', async () => {
    const service = { delete: jest.fn().mockResolvedValue(undefined) };
    const controller = new VillageNameController(service as never);

    await controller.delete(
      7,
      3,
      { version: 4 },
      { user: { id: '9' } },
    );

    expect(service.delete).toHaveBeenCalledWith(7, 3, 4, '9');
  });
});
