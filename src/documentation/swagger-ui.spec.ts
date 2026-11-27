import { Module, RequestMethod } from '@nestjs/common';
import {
  PATH_METADATA,
  METHOD_METADATA,
  HTTP_CODE_METADATA,
} from '@nestjs/common/constants';
import { AuthController } from '../auth/auth.controller';
import { BrowserAuthController } from '../auth/browser-auth.controller';
import { UsersController } from '../users/users.controller';
import { VerificationController } from '../verification/verification.controller';
import { AuditController } from '../audit/audit.controller';
import { ROLES_KEY } from '../common/auth/roles.decorator';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { setupSwaggerUi } from './swagger-ui';

@Module({})
class DocumentationTestModule {}

describe('Swagger UI using the checked-in OpenAPI contract', () => {
  let app: INestApplication;
  const original = readFileSync(
    resolve(__dirname, '../../docs/qaryati.openapi.json'),
    'utf8',
  );

  const authPaths = Object.keys(JSON.parse(readFileSync(
    resolve(__dirname, '../../docs/authentication-users-verification.openapi.json'), 'utf8',
  )).paths);
  const authErrorRef = '#/components/schemas/AuthenticationUsersVerificationApiError';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [DocumentationTestModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    setupSwaggerUi(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves the interactive UI without requiring an API token', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs/')
      .expect(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('Qaryati — API Documentation');
    expect(response.text).toContain('swagger-ui-bundle.js');
  });

  it('renders accessible section navigation from the same contract', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs/')
      .expect(200);
    const document = JSON.parse(original);
    expect(response.text).toContain('aria-label="API sections"');
    expect(response.text).toContain('id="api-reference"');
    expect(response.text).toContain('84</strong> documented operations');
    for (const tag of document.tags) {
      expect(response.text).toContain(
        'href="#/' + encodeURIComponent(tag.name) + '"',
      );
    }
    expect(response.text.match(/id="swagger-ui"/g)).toHaveLength(1);
  });

  it('accepts /api/docs without adding the API prefix again', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs');
    expect([200, 301]).toContain(response.status);
    if (response.status === 301)
      expect(response.headers.location).toBe('/api/docs/');
    await request(app.getHttpServer())
      .get('/api/v1/api/docs/openapi.json')
      .expect(404);
  });

  it('serves exactly the original specification with no generated endpoint definitions', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs/openapi.json')
      .expect(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.text).toBe(original);
    expect(response.body.openapi).toBe('3.0.3');
    expect(response.body.servers[0].url).toBe('/');
    expect(
      Object.keys(response.body.paths).filter((path) => !path.startsWith('/api/v1/')).sort(),
    ).toEqual(['/', '/governorates', '/governorates/{id}', '/local-authorities', '/local-authorities/{id}']);
  });

  it('retains JWT authorization, roles, examples and status codes from the contract', async () => {
    const { body: document } = await request(app.getHttpServer()).get(
      '/api/docs/openapi.json',
    );
    expect(document.components.securitySchemes.bearerAuth).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
    const operations = Object.values(document.paths).flatMap((path) =>
      Object.entries(path as object).filter(([method]) => /^(get|post|put|patch|delete)$/.test(method)).map(([, operation]) => operation),
    );
    expect(operations).toHaveLength(84);
    for (const operation of operations as {
      responses: Record<string, unknown>;
    }[]) {
      expect(operation).toHaveProperty('security');
      expect(operation).toHaveProperty('tags');
      expect(
        Object.keys(operation.responses).some((status) =>
          /^2\d\d$/.test(status),
        ),
      ).toBe(true);
    }
    expect(document.paths['/api/v1/auth/login'].post.security).toEqual([]);
    expect(document.paths['/api/v1/users'].get.security).toEqual([
      { bearerAuth: [] },
      { browserCookie: [] },
    ]);
  });

  it('documents the actual ADMIN-only audit route and safe paginated schema', () => {
    const document = JSON.parse(original);
    const operation = document.paths['/api/v1/audit-logs'].get;
    expect(operation.security).toEqual([
      { bearerAuth: [] },
      { browserCookie: [] },
    ]);
    expect(operation['x-required-roles']).toEqual(['ADMIN']);
    expect(Object.keys(operation.responses).sort()).toEqual([
      '200',
      '400',
      '401',
      '403',
      '500',
    ]);
    expect(
      operation.parameters
        .map((parameter: { name: string }) => parameter.name)
        .sort(),
    ).toEqual([
      'action',
      'actorUserId',
      'entityId',
      'entityType',
      'from',
      'page',
      'requestId',
      'size',
      'to',
    ]);
    const schema = document.components.schemas.AuditDetails;
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties).sort()).toEqual([
      'dataStatus',
      'enabled',
      'role',
      'verifiedAt',
      'verifiedBy',
    ]);
    expect(document.components.schemas.AuditLogView.properties.id.type).toBe(
      'string',
    );
    expect(document.components.schemas.AuthenticationUsersVerificationApiError.allOf[1].properties.code.enum).toContain(
      operation.responses['400'].content['application/json'].example.code,
    );
  });

  it('resolves every local OpenAPI reference including audit schemas', () => {
    const document = JSON.parse(original);
    const visit = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if ('$ref' in node) {
        const reference = (node as { $ref: string }).$ref;
        expect(reference.startsWith('#/')).toBe(true);
        const target = reference
          .slice(2)
          .split('/')
          .reduce((value: any, key: string) => value?.[key], document);
        expect(target).toBeDefined();
      }
      Object.values(node).forEach(visit);
    };
    visit(document);
  });

  it('declares a login 429 example consistent with ApiError and Retry-After', () => {
    const document = JSON.parse(original);
    const response = document.paths['/api/v1/auth/login'].post.responses['429'];
    const media = response.content['application/json'];
    const schema = document.components.schemas.AuthenticationUsersVerificationApiError.allOf[1];
    const example = media.example;
    expect(media.schema.$ref).toBe(authErrorRef);
    expect(example.statusCode).toBe(429);
    expect(example.code).toBe('TOO_MANY_REQUESTS');
    for (const required of schema.required) {
      expect(example).toHaveProperty(required);
    }
    for (const [key, value] of Object.entries(example)) {
      const property = schema.properties[key];
      expect(property).toBeDefined();
      if (property.type === 'integer') {
        expect(Number.isInteger(value)).toBe(true);
        if (property.minimum !== undefined)
          expect(value).toBeGreaterThanOrEqual(property.minimum);
        if (property.maximum !== undefined)
          expect(value).toBeLessThanOrEqual(property.maximum);
      } else {
        expect(typeof value).toBe(property.type);
      }
      if (property.enum) expect(property.enum).toContain(value);
      if (property.format === 'date-time')
        expect(Number.isNaN(Date.parse(String(value)))).toBe(false);
    }
    const retry = response.headers['Retry-After'];
    expect(retry.description).toMatch(/seconds/i);
    expect(retry.schema).toMatchObject({ type: 'integer', minimum: 1 });
    expect(Number.isInteger(retry.example)).toBe(true);
    expect(retry.example).toBeGreaterThanOrEqual(retry.schema.minimum);
  });

  it('loads the local contract and exposes roles without persisting authorization or using an external validator', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs/swagger-ui-init.js')
      .expect(200);
    expect(response.text).toContain('"url": "/api/docs/openapi.json"');
    expect(response.text).toContain('"showExtensions": true');
    expect(response.text).toContain('"persistAuthorization": false');
    expect(response.text).toContain('"validatorUrl": null');
  });

  it('serves Swagger JavaScript and styles locally', async () => {
    await request(app.getHttpServer())
      .get('/api/docs/swagger-ui-bundle.js')
      .expect(200);
    const response = await request(app.getHttpServer())
      .get('/api/docs/swagger-ui.css')
      .expect(200);
    expect(response.headers['content-type']).toContain('text/css');
  });
  it('configures Swagger Bearer requests to omit automatic cookies', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs/swagger-ui-init.js')
      .expect(200);
    expect(response.text).toContain('withCredentials');
    expect(response.text).toContain('request.credentials =');
    expect(response.text).toContain('omit');
  });
  it('documents the separate paginated user contract without changing the legacy Array', () => {
    const document = JSON.parse(original);
    const operation = document.paths['/api/v1/users/paginated'].get;
    expect(
      document.paths['/api/v1/users'].get.responses['200'].content[
        'application/json'
      ].schema.type,
    ).toBe('array');
    expect(operation['x-required-roles']).toEqual(['ADMIN']);
    expect(
      operation.parameters.map((p: { name: string }) => p.name).sort(),
    ).toEqual(['page', 'size', 'role', 'enabled', 'q', 'sort'].sort());
    expect(
      operation.responses['200'].content['application/json'].schema.$ref,
    ).toBe('#/components/schemas/UserPage');
    expect(
      operation.responses['400'].content['application/json'].example.code,
    ).toBe('VALIDATION_ERROR');
    expect(document.components.schemas.UserListItem.properties.id.type).toBe(
      'string',
    );
    expect(document.components.schemas.UserPage.required).toEqual([
      'content',
      'page',
      'size',
      'totalElements',
      'totalPages',
    ]);
  });

  it('matches every scoped controller method, path, role and success status', () => {
    const document = JSON.parse(original);
    const actual: string[] = [];
    for (const controller of [
      AuthController,
      BrowserAuthController,
      UsersController,
      VerificationController,
      AuditController,
    ]) {
      const prefix = Reflect.getMetadata(PATH_METADATA, controller);
      for (const key of Object.getOwnPropertyNames(controller.prototype)) {
        if (key === 'constructor') continue;
        const handler = Reflect.get(controller.prototype, key);
        const method = Reflect.getMetadata(METHOD_METADATA, handler);
        if (method === undefined) continue;
        const verb = RequestMethod[method].toLowerCase();
        const route = (
          '/' +
          prefix +
          '/' +
          Reflect.getMetadata(PATH_METADATA, handler)
        )
          .replace(/\/+/g, '/')
          .replace(/\/$/, '')
          .replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{$1}');
        actual.push(verb + ' ' + route);
        const operation = document.paths[route]?.[verb];
        expect(operation).toBeDefined();
        const status =
          Reflect.getMetadata(HTTP_CODE_METADATA, handler) ??
          (verb === 'post' ? 201 : 200);
        expect(operation.responses[String(status)]).toBeDefined();
        expect(operation['x-required-roles']).toEqual(
          Reflect.getMetadata(ROLES_KEY, handler) ??
            Reflect.getMetadata(ROLES_KEY, controller) ??
            [],
        );
      }
    }
    const documented = authPaths.flatMap((path) =>
      Object.keys(document.paths[path]).map((method) => method + ' ' + path),
    );
    expect(documented.sort()).toEqual(actual.sort());
  });

  it('documents cookie/CSRF separation and the conditional bootstrap without leaking JWTs', () => {
    const document = JSON.parse(original);
    const paths = document.paths;
    const login = paths['/api/v1/auth/browser/login'].post;
    const bootstrap = paths['/api/v1/auth/browser/csrf'].get;
    const logout = paths['/api/v1/auth/browser/logout'].post;
    expect(login.security).toEqual([{ csrfCookie: [], csrfHeader: [] }]);
    expect(logout.security).toEqual([
      { browserCookie: [], csrfCookie: [], csrfHeader: [] },
    ]);
    expect(bootstrap['x-security-by-purpose']).toEqual({
      login: [],
      session: [{ browserCookie: [] }],
    });
    expect(
      bootstrap.parameters.find(
        (parameter: any) => parameter.name === 'purpose',
      ),
    ).toMatchObject({ required: true, schema: { enum: ['login', 'session'] } });
    for (const operation of [login, bootstrap, logout]) {
      expect(operation['x-browser-auth-disabled-by-default']).toBe(true);
      expect(operation.responses['404']).toBeDefined();
    }
    const schema = document.components.schemas.BrowserLoginResponse;
    expect(Object.keys(schema.properties).sort()).toEqual([
      'csrfToken',
      'expires_in',
      'user',
    ]);
    expect(schema.additionalProperties).toBe(false);
    expect(logout.responses['204'].content).toBeUndefined();
    expect(login.responses['429'].headers['Retry-After']).toBeDefined();
    expect(login.responses['200'].headers['Set-Cookie'].schema.type).toBe(
      'array',
    );
  });

  it('keeps public Bearer login and adds CSRF only to the Cookie write alternative', () => {
    const document = JSON.parse(original);
    expect(document.paths['/api/v1/auth/login'].post.security).toEqual([]);
    expect(
      document.paths['/api/v1/auth/login'].post.responses['200'].content[
        'application/json'
      ].schema.$ref,
    ).toBe('#/components/schemas/LoginResponse');
    expect(document.paths['/api/v1/users'].post.security).toEqual([
      { bearerAuth: [] },
      { browserCookie: [], csrfCookie: [], csrfHeader: [] },
    ]);
    expect(document.components.securitySchemes.browserCookie).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: '__Host-qaryati_access',
    });
    expect(document.components.securitySchemes.csrfHeader).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'X-CSRF-Token',
    });
    expect(
      document.paths['/api/v1/auth/browser/login'].post.responses['415']
        .content['application/json'].example,
    ).toMatchObject({
      statusCode: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'JSON required',
    });
    expect(document.components.schemas.AuthenticationUsersVerificationApiError.allOf[1].properties.code.enum).toContain(
      'UNSUPPORTED_MEDIA_TYPE',
    );
    for (const item of authPaths.map((path) => document.paths[path])) {
      for (const operation of Object.values(item) as any[]) {
        const response = operation.responses?.['415'];
        if (!response) continue;
        expect(response.content['application/json'].schema.$ref).toBe(
          authErrorRef,
        );
        expect(response.content['application/json'].example).toMatchObject({
          statusCode: 415,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'JSON required',
        });
        expect(response.headers['Cache-Control'].$ref).toBe(
          '#/components/headers/SensitiveCacheControl',
        );
      }
    }
  });
});
