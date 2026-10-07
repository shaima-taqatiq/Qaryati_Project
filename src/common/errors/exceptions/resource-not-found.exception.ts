import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../error-code';

export class ResourceNotFoundException extends HttpException {
  constructor(message = 'Resource not found') {
    super(
      {
        code: ErrorCode.RESOURCE_NOT_FOUND,
        message,
      },
      HttpStatus.NOT_FOUND,
    );
  }
}