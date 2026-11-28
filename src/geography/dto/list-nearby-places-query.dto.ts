import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import {
  PageQueryDto,
  SafePageOffset,
} from '../../common/dto/page-query.dto';
import { toSafeInteger } from '../../common/utils/safe-integer';

export class ListNearbyPlacesQueryDto extends PageQueryDto {
  // Read the raw property because the inherited @Type runs before @Transform.
  // Redeclaring any validator here hides all inherited ones, so restate them.
  @Transform(({ obj, key, value }) => toSafeInteger(obj[key] ?? value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  @SafePageOffset()
  override page = 1;

  @Transform(({ obj, key, value }) => toSafeInteger(obj[key] ?? value))
  override size = 20;
}
