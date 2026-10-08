import { BadRequestException } from '@nestjs/common';
import { ErrorCode } from './error-code';

describe('Validation error model', () => {
  it('should use the unified validation error shape', () => {
    const exception = new BadRequestException({
      code: ErrorCode.VALIDATION_ERROR,
      message: 'Validation failed',
      fieldErrors: [
        {
          field: 'name',
          message: 'name must be a string',
        },
      ],
    });

    const response = exception.getResponse() as {
      code: ErrorCode;
      message: string;
      fieldErrors: {
        field: string;
        message: string;
      }[];
    };

    expect(response).toEqual({
      code: ErrorCode.VALIDATION_ERROR,
      message: 'Validation failed',
      fieldErrors: [
        {
          field: 'name',
          message: 'name must be a string',
        },
      ],
    });
  });
});