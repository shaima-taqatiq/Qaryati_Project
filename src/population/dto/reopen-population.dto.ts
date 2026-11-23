import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';

export class ReopenPopulationDto {
  @IsInt()
  @Min(0)
  version: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'reason must not be blank' })
  @MaxLength(1000)
  reason: string;
}
