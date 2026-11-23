import { IsInt, Max, Min } from 'class-validator';
import { CreateSourceDto } from './create-source.dto';

export class UpdateSourceDto extends CreateSourceDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
