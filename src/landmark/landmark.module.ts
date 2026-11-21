import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LandmarkController } from './controllers/landmark.controller';
import { Landmark } from './entities/landmark.entity';
import { LandmarkService } from './services/landmark.service';

@Module({
  imports: [TypeOrmModule.forFeature([Landmark])],
  controllers: [LandmarkController],
  providers: [LandmarkService],
})
export class LandmarkModule {}
