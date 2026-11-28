import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateBy,
} from 'class-validator';
import { toSafeInteger } from '../utils/safe-integer';

export const MAX_PAGE_OFFSET = Number.MAX_SAFE_INTEGER;

export class PageQueryDto {
  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  @ValidateBy({
    name: 'safePageOffset',
    validator: {
      validate: (page, args) => {
        const size = (args!.object as PageQueryDto).size;

        if (
          !Number.isSafeInteger(page) ||
          page < 1 ||
          !Number.isSafeInteger(size) ||
          size < 1 ||
          size > 100
        ) {
          return true;
        }

        return BigInt(page - 1) * BigInt(size) <= BigInt(MAX_PAGE_OFFSET);
      },
      defaultMessage: () => 'page and size must produce a safe integer offset',
    },
  })
  page = 1;

  @IsOptional()
  @Transform(({ value }) => toSafeInteger(value))
  @IsInt()
  @Min(1)
  @Max(100)
  size = 20;

  @IsOptional()
  @IsString()
  sort?: string;
}
