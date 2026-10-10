import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Source } from './entities/source.entity';
import { SourceFacade, SourceFacadeService } from './facades/source.facade';

@Module({
  imports: [TypeOrmModule.forFeature([Source])],
  providers: [
    SourceFacadeService,
    { provide: SourceFacade, useExisting: SourceFacadeService },
  ],
  exports: [SourceFacade],
})
export class SourceModule {}
