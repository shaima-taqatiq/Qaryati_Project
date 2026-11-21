import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CulturalElementController } from './controllers/cultural-element.controller';
import { CulturalElement } from './entities/cultural-element.entity';
import { CulturalElementService } from './services/cultural-element.service';

@Module({
  imports: [TypeOrmModule.forFeature([CulturalElement])],
  controllers: [CulturalElementController],
  providers: [CulturalElementService],
})
export class CulturalElementModule {}
