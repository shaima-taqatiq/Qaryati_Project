import { IsEnum, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/dto/page-query.dto';
import { SourceType } from '../entities/source.entity';

export class ListSourcesQueryDto extends PageQueryDto {
  @IsOptional()
  @IsEnum(SourceType)
  sourceType?: SourceType;
}
