import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { UsersService, LAST_ACTIVE_ADMIN_LOCK_KEY } from './users.service';
import { AppUser } from './entities/app-user.entity';
import { AuditService } from '../audit/audit.service';
import { Role } from '../common/auth/role.enum';

describe('Last enabled ADMIN policy and lock order', () => {
  let service: UsersService, target: AppUser, exists: boolean, order: string[];
  let update: jest.Mock,
    record: jest.Mock,
    query: jest.Mock,
    transaction: jest.Mock,
    qb: any;
  beforeEach(() => {
    target = {
      id: '9007199254740993',
      role: Role.ADMIN,
      enabled: true,
    } as AppUser;
    exists = false;
    order = [];
    qb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      setLock: jest.fn(() => {
        order.push('row');
        return qb;
      }),
      getOne: jest.fn(async () => target),
      getExists: jest.fn(async () => {
        order.push('check');
        return exists;
      }),
    };
    update = jest.fn(async () => {
      order.push('update');
      return { affected: 1 };
    });
    const repo = { createQueryBuilder: jest.fn(() => qb), update };
    query = jest.fn(async () => {
      order.push('advisory');
      return [];
    });
    const manager = { query, getRepository: jest.fn(() => repo) };
    transaction = jest.fn(async (isolation, callback) => {
      expect(isolation).toBe('READ COMMITTED');
      return callback(manager);
    });
    record = jest.fn(async () => {
      order.push('audit');
    });
    service = new UsersService(
      repo as unknown as Repository<AppUser>,
      { transaction } as unknown as DataSource,
      { record } as unknown as AuditService,
      { revokeAllWithin: jest.fn().mockResolvedValue(undefined) } as never,
    );
  });
  it.each(['role', 'status'])(
    'rejects removing the last enabled ADMIN by %s with no mutation or Audit',
    async (kind) => {
      const change =
        kind === 'role'
          ? service.updateRole(target.id, Role.VIEWER, '9007199254740992')
          : service.updateStatus(target.id, false, '9007199254740992');
      await expect(change).rejects.toBeInstanceOf(ConflictException);
      expect(order).toEqual(['advisory', 'row', 'check']);
      expect(query).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [LAST_ACTIVE_ADMIN_LOCK_KEY],
      );
      expect(update).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
      expect(target.role).toBe(Role.ADMIN);
      expect(target.enabled).toBe(true);
    },
  );
  it.each(['role', 'status'])(
    'permits %s when another enabled ADMIN exists',
    async (kind) => {
      exists = true;
      if (kind === 'role')
        await service.updateRole(target.id, Role.EDITOR, '9007199254740992');
      else await service.updateStatus(target.id, false, '9007199254740992');
      expect(order).toEqual(['advisory', 'row', 'check', 'update', 'audit']);
      expect(qb.andWhere).toHaveBeenCalledWith('otherAdmin.id <> :id', {
        id: '9007199254740993',
      });
      expect(qb.andWhere).toHaveBeenCalledWith(
        'otherAdmin.enabled = :enabled',
        { enabled: true },
      );
      expect(record.mock.calls[0][1].entityId).toBe('9007199254740993');
    },
  );
  it.each([
    ['disabled ADMIN demotion', Role.ADMIN, false, 'role', Role.VIEWER],
    ['ADMIN reactivation', Role.ADMIN, false, 'status', true],
    ['promotion', Role.VIEWER, true, 'role', Role.ADMIN],
    ['unrelated role', Role.EDITOR, true, 'role', Role.VIEWER],
    ['unrelated deactivation', Role.VIEWER, true, 'status', false],
    ['unchanged ADMIN role', Role.ADMIN, true, 'role', Role.ADMIN],
    ['unchanged enabled status', Role.ADMIN, true, 'status', true],
  ])('does not block %s', async (_name, role, enabled, kind, value) => {
    Object.assign(target, { role, enabled });
    if (kind === 'role')
      await service.updateRole(target.id, value as Role, '42');
    else await service.updateStatus(target.id, value as boolean, '42');
    expect(qb.getExists).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledTimes(1);
  });
  it('preserves canonical self-protection before taking locks', async () => {
    await expect(
      service.updateRole('02', Role.VIEWER, '2'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateStatus('2', false, '02')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(transaction).not.toHaveBeenCalled();
  });
  it('preserves 404 after acquiring locks without Audit', async () => {
    qb.getOne.mockResolvedValue(null);
    await expect(
      service.updateStatus('123', false, '42'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(record).not.toHaveBeenCalled();
  });
  it('propagates Audit failure to the transaction without swallowing it', async () => {
    exists = true;
    record.mockRejectedValue(new Error('audit unavailable'));
    await expect(service.updateStatus(target.id, false, '42')).rejects.toThrow(
      'audit unavailable',
    );
    expect(update).toHaveBeenCalledTimes(1);
  });
});
