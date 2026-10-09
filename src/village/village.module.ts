import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GovernorateController } from './controllers/governorate.controller';
import { LocalAuthorityController } from './controllers/local-authority.controller';
import { VillageController } from './controllers/village.controller';

import { Governorate } from './entities/governorate.entity';
import { LocalAuthority } from './entities/local-authority.entity';
import { Village } from './entities/village.entity';

import { GovernorateService } from './services/governorate.service';
import { LocalAuthorityService } from './services/local-authority.service';
import { VillageService } from './services/village.service';

import { VillageFacade, VillageFacadeService } from './facades/village.facade';

@Module({
  imports: [
    TypeOrmModule.forFeature([Governorate, LocalAuthority, Village]),
  ],
  controllers: [
    GovernorateController,
    LocalAuthorityController,
    VillageController,
  ],
  providers: [
    GovernorateService,
    LocalAuthorityService,
    VillageService,
    VillageFacadeService,
    { provide: VillageFacade, useExisting: VillageFacadeService },
  ],
  exports: [
    GovernorateService,
    LocalAuthorityService,
    VillageService,
    VillageFacade,
  ],
})
export class VillageModule {}
