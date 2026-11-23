import { IsEnum, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { DataStatus } from '../../common/verification/data-status.enum';
import { LandmarkType } from '../entities/landmark-type.enum';

export class ListLandmarksQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(LandmarkType)
  landmarkType?: LandmarkType;

  @IsOptional()
  @IsEnum(DataStatus)
  dataStatus?: DataStatus;
}
