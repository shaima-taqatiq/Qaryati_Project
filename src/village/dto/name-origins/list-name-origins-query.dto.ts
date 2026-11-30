import { IsEnum, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { DataStatus } from '../../../common/verification/data-status.enum';

export class ListNameOriginsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(DataStatus)
  dataStatus?: DataStatus;
}
