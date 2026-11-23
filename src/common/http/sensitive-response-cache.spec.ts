import { applySensitiveResponseCache } from './sensitive-response-cache';
import { SensitiveResponseCacheGuard } from '../../auth/sensitive-response-cache.guard';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { BadRequestException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Person 2 sensitive-response cache policy', () => {
  it('documents the same storage policy on successful and rejected OpenAPI responses', () => {
    const document = JSON.parse(
      readFileSync(
        resolve('docs/authentication-users-verification.openapi.json'),
        'utf8',
      ),
    );
    for (const path of Object.values(document.paths) as any[]) {
      for (const operation of Object.values(path) as any[]) {
        for (const response of Object.values(
          operation.responses ?? {},
        ) as any[]) {
          for (const [header, value] of [
            ['Cache-Control', 'no-store'],
            ['Pragma', 'no-cache'],
          ]) {
            const reference = response.headers[header].$ref as string;
            const schema =
              document.components.headers[reference.split('/').pop()!];
            expect(schema.schema.enum).toEqual([value]);
          }
        }
      }
    }
  });
  it.each([
    '/api/v1/auth/login',
    '/api/v1/auth/browser/csrf?purpose=login',
    '/api/v1/auth/browser/logout',
    '/api/v1/users',
    '/api/v1/users/42/',
    '/api/v1/verification/village-names/1/status',
    '/api/v1/audit-logs?size=1',
    '/API/V1/USERS',
  ])('sets the policy for the exact owned route family: %s', (url) => {
    const response = { setHeader: jest.fn() };
    applySensitiveResponseCache({ url }, response);
    expect(response.setHeader.mock.calls).toEqual([
      ['Cache-Control', 'no-store'],
      ['Pragma', 'no-cache'],
    ]);
  });
  it.each([
    '/api/docs',
    '/api/docs/openapi.json',
    '/api/v1/villages',
    '/api/v1/users-extra',
    '/api/v1/audit-logs-export',
    '/api/v10/users',
    '/other?next=/api/v1/users',
    '',
  ])(
    'does not change Swagger, team endpoints or lookalike route families: %s',
    (path) => {
      const response = { setHeader: jest.fn() };
      applySensitiveResponseCache({ path }, response);
      expect(response.setHeader).not.toHaveBeenCalled();
    },
  );
  it('sets headers before passing control to authentication without changing request or cookies', () => {
    const request = { path: '/api/v1/users', marker: 'unchanged' };
    const response = { setHeader: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    };
    expect(
      new SensitiveResponseCacheGuard().canActivate(context as never),
    ).toBe(true);
    expect(request).toEqual({ path: '/api/v1/users', marker: 'unchanged' });
    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-store',
    );
  });
  it('also protects exceptions raised before controller guards without changing the error contract', () => {
    const response = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/api/v1/users', id: 'cache-error' }),
        getResponse: () => response,
      }),
    };
    new HttpExceptionFilter().catch(
      new BadRequestException('Malformed JSON'),
      context as never,
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-store',
    );
    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        requestId: 'cache-error',
        message: 'Malformed JSON',
      }),
    );
  });
});
