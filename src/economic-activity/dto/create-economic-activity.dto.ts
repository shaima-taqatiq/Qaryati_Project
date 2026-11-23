import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsOptional, IsString, Matches, NotContains } from 'class-validator';
import { EconomicActivityCategory } from '../entities/economic-activity.entity';

export class CreateEconomicActivityDto {
  @IsEnum(EconomicActivityCategory)
  category: EconomicActivityCategory;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  // PostgreSQL VARCHAR counts Unicode code points, including variation selectors.
  @Matches(/^.{1,200}$/su, { message: 'name must contain between 1 and 200 characters after trimming' })
  @NotContains('\0')
  name: string;

  @IsOptional()
  @IsString()
  @NotContains('\0')
  description?: string | null;
}
