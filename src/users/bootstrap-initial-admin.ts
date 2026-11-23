import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateOrReject } from 'class-validator';
import type { DataSource } from 'typeorm';
import { CreateUserDto } from './dto/create-user.dto';
import { Role } from '../common/auth/role.enum';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { hashUserPassword } from './security/password-hashing';
import { LAST_ACTIVE_ADMIN_LOCK_KEY } from './users.service';

// CLI-only; not a provider, controller, seed, or startup hook. The caller must
// independently verify the owned local database before opening this DataSource.
export async function bootstrapInitialAdmin(
  dataSource: DataSource,
  input: { username: string; email: string; password: string },
  audit = new AuditService(),
): Promise<{ id: string }> {
  if (
    Object.keys(input).some(
      (key) => !['username', 'email', 'password'].includes(key),
    )
  )
    throw new Error('Unsupported bootstrap field');
  const dto = plainToInstance(CreateUserDto, { ...input, role: Role.ADMIN });
  await validateOrReject(dto, { whitelist: true, forbidNonWhitelisted: true });
  const passwordHash = await hashUserPassword(dto.password);
  return dataSource.transaction('READ COMMITTED', async (manager) => {
    await manager.query('SELECT pg_advisory_xact_lock($1::bigint)', [
      LAST_ACTIVE_ADMIN_LOCK_KEY,
    ]);
    const existing = await manager.query(
      "SELECT EXISTS(SELECT 1 FROM app_user WHERE role='ADMIN') AS present",
    );
    if (existing[0].present)
      throw new ConflictException('Initial administrator already exists');
    const inserted = await manager.query(
      "INSERT INTO app_user(username,email,password_hash,role,enabled) VALUES($1,$2,$3,'ADMIN',true) RETURNING id::text AS id",
      [dto.username.trim(), dto.email.trim().toLowerCase(), passwordHash],
    );
    const id = inserted[0].id as string;
    await audit.record(manager, {
      userId: null,
      entityType: 'AppUser',
      entityId: id,
      action: AuditAction.CREATE,
      oldValue: null,
      newValue: { role: Role.ADMIN, enabled: true },
      requestId: randomUUID(),
    });
    return { id };
  });
}
