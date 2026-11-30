import { IsEnum, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { DataStatus } from '../../../common/verification/data-status.enum';
import { NameType } from '../../entities/names/name-type.enum';

export class ListVillageNamesQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(NameType)
  nameType?: NameType;

  @IsOptional()
  @IsEnum(DataStatus)
  dataStatus?: DataStatus;
}
