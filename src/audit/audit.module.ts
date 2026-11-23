import { AuditController } from './audit.controller';
import { AuditReaderService } from './audit-reader.service';

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditLog } from './entities/audit-log.entity';
import { AuditService } from './audit.service';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  controllers: [AuditController],
  providers: [AuditService, AuditReaderService],
  exports: [AuditService],
})
export class AuditModule {}
