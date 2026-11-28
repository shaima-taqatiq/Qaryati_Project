import { BrowserAuthConfig } from './auth/browser-auth.config';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import './common/config/postgres-types';
import { AppModule } from './app.module';
import { setupSwaggerUi } from './documentation/swagger-ui';
import { applySecurityHeaders } from './common/http/security-headers';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { ErrorCode } from './common/errors/error-code';
import { OperationalLoggerService } from './common/logging/operational-logger.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  applySecurityHeaders(app);

  const browser = app.get(BrowserAuthConfig);
  if (browser.trustedProxies.length)
    app
      .getHttpAdapter()
      .getInstance()
      .set('trust proxy', browser.trustedProxies);
  if (browser.enabled) {
    app.enableCors({
      origin: browser.origins,
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Request-Id',
      ],
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
    });
  }
  app.useGlobalFilters(
    new HttpExceptionFilter(app.get(OperationalLoggerService)),
  );

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,

      exceptionFactory: (errors) => {
        const fieldErrors = errors.map((error) => ({
          field: error.property,
          message: Object.values(error.constraints ?? {}).join(', '),
        }));

        return new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Validation failed',
          fieldErrors,
        });
      },
    }),
  );

  setupSwaggerUi(app);

  const host = process.env.APP_HOST;
  if (host !== undefined && !['127.0.0.1', '::1'].includes(host))
    throw new Error('APP_HOST, when supplied, must be loopback');
  if (host) await app.listen(process.env.PORT ?? 3000, host);
  else await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
