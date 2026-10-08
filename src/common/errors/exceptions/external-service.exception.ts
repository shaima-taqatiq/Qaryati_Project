import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../error-code';

export class ExternalServiceException extends HttpException {
  constructor(message = 'External service unavailable') {
    super(
      {
        code: ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
        message,
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}