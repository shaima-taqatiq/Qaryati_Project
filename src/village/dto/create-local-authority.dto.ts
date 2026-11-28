import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateLocalAuthorityDto {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  governorateId: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  nameAr: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string;

  @IsString()
  @IsNotEmpty()
  @IsIn(['MUNICIPALITY', 'VILLAGE_COUNCIL', 'JOINT_COUNCIL', 'OTHER'])
  authorityType: string;
}
