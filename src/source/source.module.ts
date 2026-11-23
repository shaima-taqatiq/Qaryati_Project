import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';

import { Source } from './entities/source.entity';
import { SourceController } from './controllers/source.controller';
import { SourceService } from './services/source.service';
import { SourceFacade, SourceFacadeService } from './facades/source.facade';

@Module({
  imports: [TypeOrmModule.forFeature([Source]), AuditModule],
  controllers: [SourceController],
  providers: [
    SourceService,
    SourceFacadeService,
    { provide: SourceFacade, useExisting: SourceFacadeService },
  ],
  exports: [SourceFacade],
})
export class SourceModule {}
