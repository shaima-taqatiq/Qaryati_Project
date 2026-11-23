import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';

import { Role } from '../../common/auth/role.enum';
import { ROLES_KEY } from '../../common/auth/roles.decorator';
import { NearbyPlaceController } from './nearby-place.controller';
import { VillageLocationController } from './village-location.controller';

const meta = <T>(key: string, target: object, name: string): T =>
  Reflect.getMetadata(key, (target as Record<string, object>)[name]) as T;

const READERS = [Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER];
const WRITERS = [Role.ADMIN, Role.EDITOR];

describe('VillageLocationController', () => {
  const proto = VillageLocationController.prototype;

  it('is mounted under the village', () => {
    expect(Reflect.getMetadata(PATH_METADATA, VillageLocationController)).toBe(
      'api/v1/villages/:villageId/location',
    );
  });

  it('exposes GET and PUT only: no DELETE', () => {
    const methods = Object.getOwnPropertyNames(proto)
      .filter((name) => name !== 'constructor')
      .map((name) => meta<number>(METHOD_METADATA, proto, name));

    const byValue = (a: number, b: number) => a - b;
    expect(methods.sort(byValue)).toEqual(
      [RequestMethod.GET, RequestMethod.PUT].sort(byValue),
    );
  });

  it('everyone can read, only ADMIN and EDITOR can write', () => {
    expect(meta<Role[]>(ROLES_KEY, proto, 'get')).toEqual(READERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'put')).toEqual(WRITERS);
  });

  describe('PUT status code', () => {
    const response = { status: jest.fn() };
    const request = { user: { id: '2' } };

    const call = async (created: boolean) => {
      const service = {
        put: jest.fn().mockResolvedValue({ created, location: { version: 1 } }),
      };
      const controller = new VillageLocationController(service as never);
      const body = await controller.put(1, {} as never, request, response as never);
      return { body, service };
    };

    beforeEach(() => response.status.mockClear());

    it('answers 201 when the request created the location', async () => {
      const { body, service } = await call(true);

      expect(response.status).toHaveBeenCalledWith(201);
      expect(body).toEqual({ version: 1 });
      expect(service.put).toHaveBeenCalledWith(1, {}, '2');
    });

    it('answers 200 when it replaced an existing location', async () => {
      await call(false);

      expect(response.status).toHaveBeenCalledWith(200);
    });
  });
});

describe('NearbyPlaceController', () => {
  const proto = NearbyPlaceController.prototype;

  it('is mounted under the village', () => {
    expect(Reflect.getMetadata(PATH_METADATA, NearbyPlaceController)).toBe(
      'api/v1/villages/:villageId/nearby-places',
    );
  });

  it.each([
    ['findAll', RequestMethod.GET, '/'],
    ['findOne', RequestMethod.GET, ':id'],
    ['create', RequestMethod.POST, '/'],
    ['replace', RequestMethod.PUT, ':id'],
    ['delete', RequestMethod.DELETE, ':id'],
  ])('%s is routed to method %s %s', (name, method, path) => {
    expect(meta<number>(METHOD_METADATA, proto, name)).toBe(method);
    expect(meta<string>(PATH_METADATA, proto, name)).toBe(path);
  });

  it('everyone reads, ADMIN and EDITOR write, only ADMIN deletes', () => {
    expect(meta<Role[]>(ROLES_KEY, proto, 'findAll')).toEqual(READERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'findOne')).toEqual(READERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'create')).toEqual(WRITERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'replace')).toEqual(WRITERS);
    expect(meta<Role[]>(ROLES_KEY, proto, 'delete')).toEqual([Role.ADMIN]);
  });

  it('a VERIFIER or VIEWER cannot write', () => {
    for (const name of ['create', 'replace', 'delete']) {
      const roles = meta<Role[]>(ROLES_KEY, proto, name);
      expect(roles).not.toContain(Role.VERIFIER);
      expect(roles).not.toContain(Role.VIEWER);
    }
  });

  it('DELETE answers 204', () => {
    expect(meta<number>(HTTP_CODE_METADATA, proto, 'delete')).toBe(204);
  });

  it('passes the version from the query to the service on delete', async () => {
    const service = { delete: jest.fn().mockResolvedValue(undefined) };
    const controller = new NearbyPlaceController(service as never);

    await controller.delete(1, 5, { version: 3 }, { user: { id: '9' } });

    expect(service.delete).toHaveBeenCalledWith(1, 5, 3, '9');
  });
});
