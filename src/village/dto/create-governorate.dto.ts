import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateGovernorateDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  nameAr: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  nameEn: string;
}