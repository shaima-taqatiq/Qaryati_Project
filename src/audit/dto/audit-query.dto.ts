import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AuditAction } from '../entities/audit-log.entity';
import { IsAuditTimestamp } from './audit-timestamp';

export class AuditQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page = 1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  size = 20;
  @IsOptional()
  @IsString()
  @Matches(/^[1-9][0-9]{0,18}$/)
  actorUserId?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[1-9][0-9]{0,18}$/)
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
