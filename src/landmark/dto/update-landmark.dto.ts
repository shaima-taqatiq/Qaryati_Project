import { IsInt, Max, Min } from 'class-validator';
import { CreateLandmarkDto } from './create-landmark.dto';

export class UpdateLandmarkDto extends CreateLandmarkDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
