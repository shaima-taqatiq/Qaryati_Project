import { Inject, Injectable, NestMiddleware, Optional } from '@nestjs/common';
import { OperationalLoggerService } from '../logging/operational-logger.service';
import { observePerson2Completion } from '../logging/request-completion';
import { randomUUID } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { requestContext, validatedRequestId } from '../context/request-context';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  constructor(
    @Optional()
    @Inject(OperationalLoggerService)
    private readonly operationalLogger?: OperationalLoggerService,
  ) {}
  use(req: Request, res: Response, next: NextFunction): void {
    const requestId =
      validatedRequestId(req.headers['x-request-id']) ?? randomUUID();

    req.id = requestId;
    res.setHeader('X-Request-Id', requestId);

    requestContext.run({ requestId }, () => {
      observePerson2Completion(req, res, this.operationalLogger);
      next();
    });
  }
}
