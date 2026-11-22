import { IsEnum, IsOptional } from 'class-validator';

import { PageQueryDto } from '../../common/dto/page-query.dto';
import { DataStatus } from '../../common/verification/data-status.enum';

// GET filter. Declared on the DTO so the global whitelist accepts it.
export class ListPopulationQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(DataStatus)
  dataStatus?: DataStatus;
}
