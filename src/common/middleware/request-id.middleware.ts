import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { requestContext } from '../context/request-context';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const requestId =
      (req.headers['x-request-id'] as string | undefined) ??
      randomUUID();

    req.id = requestId;
    res.setHeader('X-Request-Id', requestId);

    requestContext.run({ requestId }, () => {
      next();
    });
  }
}