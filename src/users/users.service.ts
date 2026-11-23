import { AccessSessionService } from '../auth/sessions/access-session.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, Brackets, EntityManager } from 'typeorm';
import { validateSync } from 'class-validator';
import * as argon2 from 'argon2';

import { AppUser } from './entities/app-user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { Role } from '../common/auth/role.enum';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import type { PageResponse } from '../common/dto/page-response.dto';
import { escapeLike } from '../common/utils/escape-like';

export const LAST_ACTIVE_ADMIN_LOCK_KEY = '5855054093545603073';

type UserListItem = Pick<
  AppUser,
  'id' | 'username' | 'email' | 'role' | 'enabled' | 'createdAt'
>;
const userSortColumns: Readonly<Record<string, string>> = {
  createdAt: 'user.createdAt',
  username: 'user.username',
  email: 'user.email',
  id: 'user.id',
};

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(AppUser)
    private readonly usersRepository: Repository<AppUser>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly sessions: AccessSessionService,
  ) {}

  async findByEmail(email: string): Promise<AppUser | null> {
    return this.userQuery(this.usersRepository)
      .where('user.email = :email', { email })
      .getOne();
  }

  async findByEmailWithPassword(email: string): Promise<AppUser | null> {
    return this.userQuery(this.usersRepository)
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findById(id: string): Promise<AppUser | null> {
    return this.userQuery(this.usersRepository)
      .where('user.id = :id', { id: this.normalizeUserId(id) })
      .getOne();
  }

  async createUser(dto: CreateUserDto, adminId: string): Promise<UserListItem> {
    adminId = this.normalizeUserId(adminId);
    const username = dto.username.trim();
    if (username.length < 3 || username.length > 50) {
      throw new BadRequestException(
        'Username must contain between 3 and 50 characters after trimming',
      );
    }
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.usersRepository.findOne({
      where: [{ username }, { email }],
    });

    if (existingUser) {
      throw new ConflictException('Username or email already exists');
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(AppUser);
        const values = {
          username,
          email,
          passwordHash,
          role: dto.role,
          enabled: true,
        };
        // Cast in PostgreSQL, before the shared int8 -> Number parser runs.
        // Do not use save(): its generated-ID hydration can already be rounded.
        const inserted = await repository
          .createQueryBuilder()
          .insert()
          .into(AppUser)
          .values(values)
          .returning('"id"::text AS "id"')
          .execute();
        const savedUser = await this.userQuery(repository)
          .where('user.id = :id', {
            id: this.normalizeUserId(inserted.raw[0].id),
          })
          .getOneOrFail();
        await this.auditService.record(manager, {
          userId: adminId,
          entityType: 'AppUser',
          entityId: String(savedUser.id),
          action: AuditAction.CREATE,
          oldValue: null,
          newValue: { role: savedUser.role, enabled: savedUser.enabled },
        });
        const { passwordHash: _passwordHash, ...safeUser } = savedUser;
        return safeUser;
      });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new ConflictException('Username or email already exists');
      }

      throw error;
    }
  }

  async findAll(): Promise<AppUser[]> {
    return this.userQuery(this.usersRepository)
      .orderBy('user.createdAt', 'DESC')
      .getMany();
  }

  async findPaginated(
    query: ListUsersQueryDto,
  ): Promise<PageResponse<UserListItem>> {
    
    if (
      validateSync(query, { whitelist: true, forbidNonWhitelisted: true })
        .length
    )
      throw new BadRequestException('Invalid user list query');
    const builder = this.userQuery(this.usersRepository);
    if (query.role !== undefined)
      builder.andWhere('user.role = :role', { role: query.role });
    if (query.enabled !== undefined)
      builder.andWhere('user.enabled = :enabled', { enabled: query.enabled });
    if (query.q !== undefined) {
      const search = `%${escapeLike(query.q)}%`;
      builder.andWhere(
        new Brackets((part) =>
          part
            .where('user.username ILIKE :search', { search })
            .orWhere('user.email ILIKE :search', { search }),
        ),
      );
    }
    const [field, direction] = query.sort.split(',');
    const order = direction === 'asc' ? 'ASC' : 'DESC';
    builder.orderBy(userSortColumns[field], order);
    if (field !== 'id') builder.addOrderBy('user.id', order);
    const [rows, totalElements] = await builder
      .skip((query.page - 1) * query.size)
      .take(query.size)
      .getManyAndCount();
    const content = rows.map(
      ({ id, username, email, role, enabled, createdAt }) => ({
        id,
        username,
        email,
        role,
        enabled,
        createdAt,
      }),
    );
    return {
      content,
      page: query.page,
      size: query.size,
      totalElements,
      totalPages: Math.ceil(totalElements / query.size),
    };
  }

  async findOne(id: string): Promise<AppUser> {
    const user = await this.findById(id);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async updateRole(id: string, role: Role, adminId: string): Promise<AppUser> {
    if (!Object.values(Role).includes(role)) {
      throw new BadRequestException('Invalid user role');
    }

    id = this.normalizeUserId(id);
    adminId = this.normalizeUserId(adminId);

    if (id === adminId) {
      throw new ForbiddenException('You cannot change your own role');
    }

    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await this.lockAdminMembership(manager);
      const repository = manager.getRepository(AppUser);

      const user = await this.userQuery(repository)
        .setLock('pessimistic_write')
        .where('user.id = :id', { id })
        .getOne();

      if (!user) {
        throw new NotFoundException('User not found');
      }

      await this.assertAdminRemains(repository, id, user, role, user.enabled);
      const oldRole = user.role;
      user.role = role;

      // Target the exact string ID; save() internally rehydrates identifiers.
      await repository.update(id, { role });
      const savedUser = user;

      await this.auditService.record(manager, {
        userId: String(adminId),
        entityType: 'AppUser',
        entityId: String(id),
        action: AuditAction.UPDATE,
        oldValue: {
          role: oldRole,
        },
        newValue: {
          role: savedUser.role,
        },
      });

      return savedUser;
    });
  }

  async updateStatus(
    id: string,
    enabled: boolean,
    adminId: string,
  ): Promise<AppUser> {
    if (typeof enabled !== 'boolean') {
      throw new BadRequestException('Enabled must be a boolean');
    }

    id = this.normalizeUserId(id);
    adminId = this.normalizeUserId(adminId);

    if (id === adminId) {
      throw new ForbiddenException('You cannot change your own account status');
    }

    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await this.lockAdminMembership(manager);
      const repository = manager.getRepository(AppUser);

      const user = await this.userQuery(repository)
        .setLock('pessimistic_write')
        .where('user.id = :id', { id })
        .getOne();

      if (!user) {
        throw new NotFoundException('User not found');
      }

      await this.assertAdminRemains(repository, id, user, user.role, enabled);
      const oldStatus = user.enabled;
      user.enabled = enabled;

      await repository.update(id, { enabled });
      if (!enabled) await this.sessions.revokeAllWithin(manager, id);
      const savedUser = user;

      await this.auditService.record(manager, {
        userId: String(adminId),
        entityType: 'AppUser',
        entityId: String(id),
        action: AuditAction.UPDATE,
        oldValue: {
          enabled: oldStatus,
        },
        newValue: {
          enabled: savedUser.enabled,
        },
      });

      return savedUser;
    });
  }
  private async lockAdminMembership(manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock($1::bigint)', [
      LAST_ACTIVE_ADMIN_LOCK_KEY,
    ]);
  }

  private async assertAdminRemains(
    repository: Repository<AppUser>,
    id: string,
    current: AppUser,
    nextRole: Role,
    nextEnabled: boolean,
  ): Promise<void> {
    if (
      current.role !== Role.ADMIN ||
      !current.enabled ||
      (nextRole === Role.ADMIN && nextEnabled)
    )
      return;
    const alternative = await repository
      .createQueryBuilder('otherAdmin')
      .where('otherAdmin.role = :adminRole', { adminRole: Role.ADMIN })
      .andWhere('otherAdmin.enabled = :enabled', { enabled: true })
      .andWhere('otherAdmin.id <> :id', { id })
      .getExists();
    if (!alternative)
      throw new ConflictException(
        'At least one enabled ADMIN account must remain',
      );
  }

  private userQuery(repository: Repository<AppUser>) {
    // Match TypeORM's user_id hydration alias. The final projection must be
    // text, including for locked reads and password-inclusive authentication.
    return repository
      .createQueryBuilder('user')
      .addSelect('"user"."id"::text', 'user_id');
  }

  private normalizeUserId(id: string): string {
    if (typeof id !== 'string' || !/^\d{1,19}$/.test(id)) {
      throw new BadRequestException('Invalid user ID');
    }

    const value = BigInt(id);
    if (value < 1n || value > 9223372036854775807n) {
      throw new BadRequestException('Invalid user ID');
    }

    return value.toString();
  }
}
