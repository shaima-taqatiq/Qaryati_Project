import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GovernorateController } from './controllers/governorate.controller';
import { LocalAuthorityController } from './controllers/local-authority.controller';
import { Governorate } from './entities/governorate.entity';
import { LocalAuthority } from './entities/local-authority.entity';
import { GovernorateService } from './services/governorate.service';
import { LocalAuthorityService } from './services/local-authority.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Governorate,
      LocalAuthority,
    ]),
  ],
  controllers: [
    GovernorateController,
    LocalAuthorityController,
  ],
  providers: [
    GovernorateService,
    LocalAuthorityService,
  ],
  exports: [
    GovernorateService,
    LocalAuthorityService,
  ],
})
export class VillageModule {}