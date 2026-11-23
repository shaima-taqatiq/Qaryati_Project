import type { Request, Response } from 'express';
import { performance } from 'node:perf_hooks';
import { OperationalLoggerService } from './operational-logger.service';
import { person2Operation } from './person2-operation';

// Shared between middleware and early-error filter fallback; weak ownership only.
const observed = new WeakSet<Response>();
export function observePerson2Completion(
  req: Request,
  res: Response,
  logger?: OperationalLoggerService,
): void {
  try {
    const operation = person2Operation(req);
    if (!operation || !logger || observed.has(res)) return;
    observed.add(res);
    const started = performance.now();
    const requestId = req.id;
    let emitted = false;
    const complete = () => {
      if (emitted) return;
      emitted = true;
      res.removeListener('finish', complete);
      res.removeListener('close', complete);
      req.removeListener('aborted', complete);
      try {
        const closed = !res.writableFinished;
        logger.completed(
          operation,
          requestId,
          res.headersSent || !closed ? res.statusCode : null,
          performance.now() - started,
          closed,
        );
      } catch {
        /* Telemetry is never an HTTP failure. */
      }
    };
    res.once('finish', complete);
    res.once('close', complete);
    req.once('aborted', complete);
  } catch {
    /* Missing/failed telemetry must not prevent response processing. */
  }
}
