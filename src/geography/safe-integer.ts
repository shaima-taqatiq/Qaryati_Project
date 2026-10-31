import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

// Validate the original string before conversion: Number() can round a
// fractional string to an integer or merge distinct large integer strings.
// Leave invalid input untouched so DTO validators report the field error.
export function toSafeInteger(value: unknown): unknown {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return value;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

@Injectable()
export class ParseGeographyIdPipe implements PipeTransform<unknown, number> {
  transform(value: unknown): number {
    const parsed = toSafeInteger(value);
    if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < 1) {
      throw new BadRequestException('ID must be a positive safe integer');
    }
    return parsed;
  }
}
