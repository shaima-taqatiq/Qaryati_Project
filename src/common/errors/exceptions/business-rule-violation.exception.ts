import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../error-code';

export class BusinessRuleViolationException extends HttpException {
  constructor(message = 'Business rule violation') {
    super(
      {
        code: ErrorCode.BUSINESS_RULE_VIOLATION,
        message,
      },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}