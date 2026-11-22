import type { INestApplication } from '@nestjs/common';
import type { Express, Request, Response } from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import swaggerUi from 'swagger-ui-express';
import { withDocumentationShell } from './swagger-shell';

export function setupSwaggerUi(app: INestApplication): void {
  const specification = readFileSync(
    resolve(
      __dirname,
      '../../docs/authentication-users-verification.openapi.json',
    ),
    'utf8',
  );
  const contract = JSON.parse(specification);
  const express = app.getHttpAdapter().getInstance() as Express;

  express.get('/api/docs/openapi.json', (_request, response) => {
    response.type('application/json').send(specification);
  });
  const generatedHtml = swaggerUi.generateHTML(undefined, {
    customSiteTitle: 'Qaryati — API Documentation',
    customCss: readFileSync(resolve(__dirname, 'swagger-theme.css'), 'utf8'),
    swaggerOptions: {
      url: '/api/docs/openapi.json',
      deepLinking: true,
      displayRequestDuration: true,
      showExtensions: true,
      persistAuthorization: false,
      withCredentials: false,
      requestInterceptor: function (request: { credentials?: string }) {
        request.credentials = 'omit';
        return request;
      },
      validatorUrl: null,
    },
  });
  const html = withDocumentationShell(generatedHtml, contract);
  express.use(
    '/api/docs',
    swaggerUi.serve,
    (_request: Request, response: Response) => {
      response.type('html').send(html);
    },
  );
}
