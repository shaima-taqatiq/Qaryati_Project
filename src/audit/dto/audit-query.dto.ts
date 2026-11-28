import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
} from 'class-validator';
import { AuditAction } from '../entities/audit-log.entity';
import { IsAuditTimestamp } from './audit-timestamp';
import {
  toSafeInteger,
  isPositivePostgresBigInt,
} from '../../common/utils/safe-integer';

export class AuditQueryDto {
  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(100)
  size = 20;

  @IsOptional()
  @IsString()
  @ValidateBy({
    name: 'positivePostgresBigInt',
    validator: {
      validate: isPositivePostgresBigInt,
      defaultMessage: () => 'actorUserId must be a positive PostgreSQL BIGINT',
    },
  })
  actorUserId?: string;

  @IsOptional()
  @IsString()
  @ValidateBy({
    name: 'positivePostgresBigInt',
    validator: {
      validate: isPositivePostgresBigInt,
      defaultMessage: () => 'entityId must be a positive PostgreSQL BIGINT',
    },
  })
  entityId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(/^[A-Za-z][A-Za-z0-9_-]*$/)
  entityType?: string;

  @IsOptional()
  @IsEnum(AuditAction)
  action?: AuditAction;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  requestId?: string;

  @IsOptional()
  @IsAuditTimestamp()
  from?: string;

  @IsOptional()
  @IsAuditTimestamp()
  to?: string;
}
