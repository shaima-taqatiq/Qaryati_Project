import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as argon2 from 'argon2';

import { AppUser } from './entities/app-user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { Role } from '../common/auth/role.enum';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(AppUser)
    private readonly usersRepository: Repository<AppUser>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
  ) {}

  async findByEmail(email: string): Promise<AppUser | null> {
    return this.usersRepository.findOne({
      where: { email },
    });
  }

  async findByEmailWithPassword(email: string): Promise<AppUser | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findById(id: string): Promise<AppUser | null> {
    return this.usersRepository.findOne({
      where: { id: this.normalizeUserId(id) },
    });
  }

  async createUser(dto: CreateUserDto): Promise<AppUser> {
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

    const user = this.usersRepository.create({
      username,
      email,
      passwordHash,
      role: dto.role,
      enabled: true,
    });

    try {
      const savedUser = await this.usersRepository.save(user);

      const { passwordHash: _passwordHash, ...safeUser } = savedUser;

      return safeUser as AppUser;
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
    return this.usersRepository.find({
      order: {
        createdAt: 'DESC',
      },
    });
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
    adminId = this.normalizeUserId(String(adminId));

    if (id === adminId) {
      throw new ForbiddenException('You cannot change your own role');
    }

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AppUser);

      const user = await repository
        .createQueryBuilder('user')
        .setLock('pessimistic_write')
        .where('user.id = :id', { id })
        .getOne();

      if (!user) {
        throw new NotFoundException('User not found');
      }

      const oldRole = user.role;
      user.role = role;

      const savedUser = await repository.save(user);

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
    adminId = this.normalizeUserId(String(adminId));

    if (id === adminId) {
      throw new ForbiddenException('You cannot change your own account status');
    }

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AppUser);

      const user = await repository
        .createQueryBuilder('user')
        .setLock('pessimistic_write')
        .where('user.id = :id', { id })
        .getOne();

      if (!user) {
        throw new NotFoundException('User not found');
      }

      const oldStatus = user.enabled;
      user.enabled = enabled;

      const savedUser = await repository.save(user);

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
  private normalizeUserId(id: string): string {
    if (!/^\d{1,19}$/.test(id)) {
      throw new BadRequestException('Invalid user ID');
    }

    const value = BigInt(id);
    if (value < 1n || value > 9223372036854775807n) {
      throw new BadRequestException('Invalid user ID');
    }

    return value.toString();
  }
}
