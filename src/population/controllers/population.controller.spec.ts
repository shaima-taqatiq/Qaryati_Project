import 'reflect-metadata';
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';

import { Role } from '../../common/auth/role.enum';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { DataStatus } from '../../common/verification/data-status.enum';
import { PopulationController } from './population.controller';

const proto = PopulationController.prototype;
const meta = <T>(key: string, name: keyof PopulationController): T =>
  Reflect.getMetadata(key, proto[name]) as T;

describe('PopulationController routing and authorization', () => {
  it('serves the population collection under a village', () => {
    expect(Reflect.getMetadata(PATH_METADATA, PopulationController)).toBe(
      'api/v1/villages/:villageId/population',
    );
  });

  it.each([
    ['updateStatus', RequestMethod.PATCH, ':id/status'],
    ['reopen', RequestMethod.POST, ':id/reopen'],
  ] as const)('%s is routed to %s %s', (name, method, path) => {
    expect(meta<number>(METHOD_METADATA, name)).toBe(method);
    expect(meta<string>(PATH_METADATA, name)).toBe(path);
  });

  it('reopen answers 200, not the POST default of 201', () => {
    expect(meta<number>(HTTP_CODE_METADATA, 'reopen')).toBe(200);
  });

  it.each(['updateStatus', 'reopen'] as const)(
    '%s is limited to ADMIN and VERIFIER (no EDITOR, no VIEWER)',
    (name) => {
      const roles = meta<Role[]>(ROLES_KEY, name);

      expect([...roles].sort()).toEqual([Role.ADMIN, Role.VERIFIER].sort());
    },
  );

  it('keeps the CRUD roles: editors write, only admins delete, everyone reads', () => {
    expect(meta<Role[]>(ROLES_KEY, 'create')).toEqual([Role.ADMIN, Role.EDITOR]);
    expect(meta<Role[]>(ROLES_KEY, 'update')).toEqual([Role.ADMIN, Role.EDITOR]);
    expect(meta<Role[]>(ROLES_KEY, 'delete')).toEqual([Role.ADMIN]);
    expect(meta<Role[]>(ROLES_KEY, 'findAll')).toEqual([
      Role.ADMIN,
      Role.EDITOR,
      Role.VERIFIER,
      Role.VIEWER,
    ]);
  });

  it('a VERIFIER cannot edit values (PUT stays ADMIN/EDITOR)', () => {
    expect(meta<Role[]>(ROLES_KEY, 'update')).not.toContain(Role.VERIFIER);
  });
});

describe('PopulationController.findAll', () => {
  it('forwards pagination and the validated status filter to the service', async () => {
    const service = { findAll: jest.fn().mockResolvedValue('page') };
    const controller = new PopulationController(service as never, {} as never);

    const query = { page: 2, size: 10, dataStatus: DataStatus.VERIFIED };
    await expect(controller.findAll(7, query as never)).resolves.toBe('page');
    expect(service.findAll).toHaveBeenCalledWith(7, query, DataStatus.VERIFIED);

    await controller.findAll(7, { page: 1, size: 20 } as never);
    expect(service.findAll).toHaveBeenLastCalledWith(7, { page: 1, size: 20 }, undefined);
  });
});

describe('PopulationController.delete', () => {
  it('forwards the expected version from the query string', async () => {
    const service = { delete: jest.fn().mockResolvedValue(undefined) };
    const controller = new PopulationController(service as never, {} as never);

    await controller.delete(7, 3, { version: 4 }, { user: { id: '9' } });
    expect(service.delete).toHaveBeenCalledWith(7, 3, 4, '9');
  });
});
