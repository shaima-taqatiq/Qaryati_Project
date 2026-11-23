import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { Role } from '../../common/auth/role.enum';

export const USER_LIST_QUERY_KEYS: readonly string[] = [
  'page',
  'size',
  'role',
  'enabled',
  'q',
  'sort',
];
export const MAX_USER_LIST_OFFSET = 1_000_000;
export const USER_LIST_SORTS = ['createdAt', 'username', 'email', 'id'].flatMap(
  (field) => ['asc', 'desc'].map((direction) => `${field},${direction}`),
);
const strictInteger = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  return value.length <= 16 &&
    /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value))
    ? Number(value)
    : value;
};

export class ListUsersQueryDto {
  @Transform(strictInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  @ValidateBy({
    name: 'safeUserListOffset',
    validator: {
      validate: (page, args) => {
        const size = (args!.object as ListUsersQueryDto).size;
        if (
          !Number.isSafeInteger(page) ||
          page < 1 ||
          !Number.isSafeInteger(size) ||
          size < 1 ||
          size > 100
        )
          return true;
        return BigInt(page - 1) * BigInt(size) <= BigInt(MAX_USER_LIST_OFFSET);
      },
      defaultMessage: () =>
        `page and size must not produce an offset greater than ${MAX_USER_LIST_OFFSET}`,
    },
  })
  page = 1;

  @Transform(strictInteger)
  @IsInt()
  @Min(1)
  @Max(100)
  size = 20;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(Role)
  role?: Role;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    value === 'true'
      ? true
      : value === 'false'
        ? false
        : typeof value === 'boolean'
          ? String(value)
          : value,
  )
  @IsBoolean()
  enabled?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 150)
  q?: string;

  @IsIn(USER_LIST_SORTS)
  sort = 'createdAt,desc';
}
