
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { VillageName } from '../village/entities/names/village-name.entity';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

@Module({
  imports: [TypeOrmModule.forFeature([VillageName])],
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
