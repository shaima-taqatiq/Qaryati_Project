import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../error-code';

export class ConflictException extends HttpException {
  constructor(message = 'Resource conflict') {
    super(
      {
        code: ErrorCode.CONFLICT,
        message,
      },
      HttpStatus.CONFLICT,
    );
  }
}