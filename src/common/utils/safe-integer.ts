import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

export function toSafeInteger(value: unknown): unknown {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return value;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

@Injectable()
export class ParseSafeIdPipe implements PipeTransform<unknown, number> {
  transform(value: unknown): number {
    const parsed = toSafeInteger(value);
    if (
      typeof parsed !== 'number' ||
      !Number.isSafeInteger(parsed) ||
      parsed < 1
    ) {
      throw new BadRequestException('ID must be a positive safe integer');
    }
    return parsed;
  }
}
export function toSafeSignedInteger(value: unknown): unknown {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) {
    return value;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

export function isPositivePostgresBigInt(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    /^[1-9]\d{0,18}$/.test(value) &&
    BigInt(value) <= 9223372036854775807n
  );
}
