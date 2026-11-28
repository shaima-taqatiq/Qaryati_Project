import { Module } from '@nestjs/common';
import { SourceModule } from '../source/source.module';
import { AuditModule } from '../audit/audit.module';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GovernorateController } from './controllers/governorate.controller';
import { LocalAuthorityController } from './controllers/local-authority.controller';
import { VillageController } from './controllers/village.controller';
import { VillageNameController } from './controllers/village-name.controller';
import { NameOriginController } from './controllers/name-origin.controller';

import { Governorate } from './entities/governorate.entity';
import { LocalAuthority } from './entities/local-authority.entity';
import { Village } from './entities/village.entity';
import { VillageName } from './entities/names/village-name.entity';
import { NameOrigin } from './entities/name-origins/name-origin.entity';

import { GovernorateService } from './services/governorate.service';
import { LocalAuthorityService } from './services/local-authority.service';
import { VillageService } from './services/village.service';
import { VillageNameService } from './services/names/village-name.service';
import { NameOriginService } from './services/name-origins/name-origin.service';

import { VillageFacade, VillageFacadeService } from './facades/village.facade';

@Module({
  imports: [
    TypeOrmModule.forFeature([Governorate, LocalAuthority, Village, VillageName, NameOrigin]),
    SourceModule,
    AuditModule,
  ],
  controllers: [
    GovernorateController,
    LocalAuthorityController,
    VillageController,
    VillageNameController,
    NameOriginController,
  ],
  providers: [
    GovernorateService,
    LocalAuthorityService,
    VillageService,
    VillageNameService,
    NameOriginService,
    VillageFacadeService,
    { provide: VillageFacade, useExisting: VillageFacadeService },
  ],
  exports: [
    GovernorateService,
    LocalAuthorityService,
    VillageService,
    VillageNameService,
    NameOriginService,
    VillageFacade,
  ],
})
export class VillageModule {}
