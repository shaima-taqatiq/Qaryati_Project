import { IsInt, Max, Min } from 'class-validator';
import { CreateCulturalElementDto } from './create-cultural-element.dto';

export class UpdateCulturalElementDto extends CreateCulturalElementDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
