import {
  HttpException,
  HttpStatus,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

import { HttpExceptionFilter } from './http-exception.filter';
import { ErrorCode } from '../errors/error-code';
import { ResourceNotFoundException } from '../errors/exceptions/resource-not-found.exception';
import { ConflictException } from '../errors/exceptions/conflict.exception';
import { BusinessRuleViolationException } from '../errors/exceptions/business-rule-violation.exception';
import { ExternalServiceException } from '../errors/exceptions/external-service.exception';

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();

  function createHost(url = '/test') {
    const response = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    const request = {
      id: 'TEST-123',
      url,
    };

    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => request,
      }),
    } as any;

    return { response, host };
  }

  it.each([
    [400, 'VALIDATION_ERROR'],
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
    [404, 'RESOURCE_NOT_FOUND'],
    [415, 'UNSUPPORTED_MEDIA_TYPE'],
    [429, 'TOO_MANY_REQUESTS'],
    [500, 'INTERNAL_SERVER_ERROR'],
  ])(
    'keeps HTTP %s mapped to %s with the same safe envelope and cache policy',
    (status, code) => {
      const { response, host } = createHost('/api/v1/users');
      filter.catch(
        new HttpException({ message: 'Safe public message' }, status as number),
        host,
      );
      expect(response.status).toHaveBeenCalledWith(status);
      expect(response.json).toHaveBeenCalledWith({
        statusCode: status,
        code,
        message: 'Safe public message',
        requestId: 'TEST-123',
        timestamp: expect.any(String),
        path: '/api/v1/users',
      });
      expect(response.setHeader).toHaveBeenCalledWith(
        'Cache-Control',
        'no-store',
      );
      expect(response.setHeader).toHaveBeenCalledWith('Pragma', 'no-cache');
    },
  );
  it.each([
    new UnsupportedMediaTypeException('JSON required'),
    new HttpException('JSON required', HttpStatus.UNSUPPORTED_MEDIA_TYPE),
  ])(
    'classifies framework and string-body HTTP 415 exceptions consistently (%#)',
    (exception) => {
      const { response, host } = createHost('/api/v1/auth/browser/login');
      filter.catch(exception, host);
      expect(response.status).toHaveBeenCalledWith(415);
      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 415,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'JSON required',
          requestId: 'TEST-123',
        }),
      );
    },
  );

  it('should transform ResourceNotFoundException', () => {
    const { response, host } = createHost();

    filter.catch(new ResourceNotFoundException('Village not found'), host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        message: 'Village not found',
        requestId: 'TEST-123',
        path: '/test',
      }),
    );
  });

  it('should transform ConflictException', () => {
    const { response, host } = createHost();

    filter.catch(new ConflictException('Name already exists'), host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 409,
        code: ErrorCode.CONFLICT,
      }),
    );
  });

  it('should transform BusinessRuleViolationException', () => {
    const { response, host } = createHost();

    filter.catch(new BusinessRuleViolationException('Invalid operation'), host);

    expect(response.status).toHaveBeenCalledWith(
      HttpStatus.UNPROCESSABLE_ENTITY,
    );

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 422,
        code: ErrorCode.BUSINESS_RULE_VIOLATION,
      }),
    );
  });

  it('should transform ExternalServiceException', () => {
    const { response, host } = createHost();

    filter.catch(
      new ExternalServiceException('External service unavailable'),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 503,
        code: ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
      }),
    );
  });

  it('should hide internal error details', () => {
    const { response, host } = createHost();

    filter.catch(new Error('SECRET DATABASE ERROR'), host);

    expect(response.status).toHaveBeenCalledWith(
      HttpStatus.INTERNAL_SERVER_ERROR,
    );

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        code: ErrorCode.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
      }),
    );

    expect(response.json).not.toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'SECRET DATABASE ERROR',
      }),
    );
  });

  it('should transform PostgreSQL duplicate error to 409 Conflict', () => {
    const { response, host } = createHost();

    const exception = new QueryFailedError('INSERT INTO villages ...', [], {
      code: '23505',
    } as any);

    filter.catch(exception, host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 409,
        code: ErrorCode.CONFLICT,
        message: 'Resource already exists',
      }),
    );
  });

  it('should transform PostgreSQL foreign key error to 409 Conflict', () => {
    const { response, host } = createHost();

    const exception = new QueryFailedError('INSERT INTO villages ...', [], {
      code: '23503',
    } as any);

    filter.catch(exception, host);

    expect(response.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 409,
        code: ErrorCode.CONFLICT,
        message:
          'Resource cannot be modified because it is referenced by another resource',
      }),
    );
  });
});
