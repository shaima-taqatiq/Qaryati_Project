import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateLocalAuthorityDto {
  @IsNotEmpty()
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
  @IsIn([
    'MUNICIPALITY',
    'VILLAGE_COUNCIL',
    'JOINT_COUNCIL',
    'OTHER',
  ])
  authorityType: string;
}