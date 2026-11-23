import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { SourceModule } from '../source/source.module';
import { VillageModule } from '../village/village.module';
import { CulturalElementController } from './controllers/cultural-element.controller';
import { CulturalElement } from './entities/cultural-element.entity';
import { CulturalElementService } from './services/cultural-element.service';

@Module({
  imports: [VillageModule, SourceModule, AuditModule, TypeOrmModule.forFeature([CulturalElement])],
  controllers: [CulturalElementController],
  providers: [CulturalElementService],
})
export class CulturalElementModule {}
