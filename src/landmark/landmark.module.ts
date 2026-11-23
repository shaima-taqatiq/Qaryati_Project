import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SourceModule } from '../source/source.module';
import { AuditModule } from '../audit/audit.module';
import { VillageModule } from '../village/village.module';
import { LandmarkController } from './controllers/landmark.controller';
import { Landmark } from './entities/landmark.entity';
import { LandmarkService } from './services/landmark.service';

@Module({
  imports: [VillageModule, SourceModule, AuditModule, TypeOrmModule.forFeature([Landmark])],
  controllers: [LandmarkController],
  providers: [LandmarkService],
})
export class LandmarkModule {}
