import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ApiError, FieldError } from '../errors/api-error';
import { ErrorCode } from '../errors/error-code';
import { applySensitiveResponseCache } from '../http/sensitive-response-cache';
import { OperationalLoggerService } from '../logging/operational-logger.service';
import { person2Operation } from '../logging/person2-operation';
import { observePerson2Completion } from '../logging/request-completion';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly operationalLogger?: OperationalLoggerService) {}
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse();
    const request = host.switchToHttp().getRequest();
    observePerson2Completion(request, response, this.operationalLogger);
    applySensitiveResponseCache(request, response);

    let status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let code: ErrorCode;
    let message: string;
    let fieldErrors: FieldError[] | undefined;

    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        code = this.getDefaultErrorCode(status);
        message = exceptionResponse;
      } else {
        const errorResponse = exceptionResponse as {
          code?: ErrorCode;
          message?: string | string[];
          fieldErrors?: FieldError[];
        };

        code = errorResponse.code ?? this.getDefaultErrorCode(status);

        if (Array.isArray(errorResponse.message)) {
          message = 'Validation failed';

          fieldErrors = errorResponse.message.map((error) => ({
            field: 'unknown',
            message: error,
          }));
        } else {
          message = errorResponse.message ?? 'Request failed';
        }

        fieldErrors = errorResponse.fieldErrors ?? fieldErrors;
      }
    } else {
      const databaseError = exception as {
        driverError?: {
          code?: string;
        };
      };

      const postgresCode = databaseError.driverError?.code;

      if (postgresCode === '23505') {
        status = HttpStatus.CONFLICT;
        code = ErrorCode.CONFLICT;
        message = 'Resource already exists';
      } else if (postgresCode === '23503') {
        status = HttpStatus.CONFLICT;
        code = ErrorCode.CONFLICT;
        message =
          'Resource cannot be modified because it is referenced by another resource';
      } else {
        // Never expose internal exception details to the client.
        code = ErrorCode.INTERNAL_SERVER_ERROR;
        message = 'Internal server error';
      }
    }

    const apiError: ApiError = {
      statusCode: status,
      code,
      message,
      requestId: request.id ?? 'unknown',
      ...(fieldErrors && { fieldErrors }),
      timestamp: new Date().toISOString(),
      path: request.authErrorPath ?? request.url,
    };

    try {
      const operation = person2Operation(request);
      if (status === 500 && operation)
        this.operationalLogger?.serverError(operation, request.id);
    } catch {}
    response.status(status).json(apiError);
  }

  private getDefaultErrorCode(status: number): ErrorCode {
    switch (status) {
      case HttpStatus.NOT_FOUND:
        return ErrorCode.RESOURCE_NOT_FOUND;

      case HttpStatus.CONFLICT:
        return ErrorCode.CONFLICT;

      case HttpStatus.UNPROCESSABLE_ENTITY:
        return ErrorCode.BUSINESS_RULE_VIOLATION;

      case HttpStatus.SERVICE_UNAVAILABLE:
        return ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE;

      case HttpStatus.BAD_REQUEST:
        return ErrorCode.VALIDATION_ERROR;

      case HttpStatus.FORBIDDEN:
        return ErrorCode.FORBIDDEN;

      case HttpStatus.TOO_MANY_REQUESTS:
        return ErrorCode.TOO_MANY_REQUESTS;

      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.UNAUTHORIZED;

      case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
        return ErrorCode.UNSUPPORTED_MEDIA_TYPE;

      default:
        return ErrorCode.INTERNAL_SERVER_ERROR;
    }
  }
}
