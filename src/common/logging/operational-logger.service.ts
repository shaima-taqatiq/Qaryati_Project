import { Inject, Injectable, Optional } from '@nestjs/common';
import { Console } from 'node:console';
import { requestContext, validatedRequestId } from '../context/request-context';
import { PERSON2_OPERATIONS, type Person2Operation } from './person2-operation';

/** Optional output seam for deterministic tests; no external transport or queue. */
export const OPERATIONAL_LOG_OUTPUT = Symbol('OPERATIONAL_LOG_OUTPUT');
type Output = Pick<Console, 'log' | 'warn' | 'error'>;
type EventName =
  'http.request.completed' | 'http.request.closed' | 'http.server_error';
const maximumDuration = 86_400_000;

@Injectable()
export class OperationalLoggerService {
  private readonly output: Output;
  private dropped = 0;
  private readonly customOutput: boolean;
  constructor(@Optional() @Inject(OPERATIONAL_LOG_OUTPUT) output?: Output) {
    this.customOutput = output !== undefined;
    this.output =
      output ??
      new Console({
        stdout: process.stdout,
        stderr: process.stderr,
        ignoreErrors: true,
      });
  }
  get droppedEventCount(): number {
    return this.dropped;
  }
  completed(
    operation: Person2Operation,
    requestId: unknown,
    status: number | null,
    durationMs: number,
    closed = false,
  ): void {
    this.emit(
      closed ? 'http.request.closed' : 'http.request.completed',
      operation,
      requestId,
      status,
      durationMs,
    );
  }
  serverError(operation: Person2Operation, requestId: unknown): void {
    this.emit('http.server_error', operation, requestId, 500, 0);
  }
  private outputReady(level: string): boolean {
    if (this.customOutput) return true;
    const stream = level === 'error' ? process.stderr : process.stdout;
    return !stream.destroyed && !stream.writableNeedDrain;
  }
  private emit(
    event: EventName,
    operation: Person2Operation,
    requestId: unknown,
    status: number | null,
    durationMs: number,
  ): void {
    try {
      if (!PERSON2_OPERATIONS.includes(operation)) return;
      const statusCode =
        Number.isInteger(status) && status! >= 100 && status! <= 599
          ? status
          : null;
      const level =
        event === 'http.server_error' ||
        (statusCode !== null && statusCode >= 500)
          ? 'error'
          : event === 'http.request.closed' ||
              [401, 403, 429].includes(statusCode!)
            ? 'warn'
            : 'info';
      if (!this.outputReady(level)) {
        this.dropped = Math.min(this.dropped + 1, Number.MAX_SAFE_INTEGER);
        return;
      }
      const record = {
        timestamp: new Date().toISOString(),
        level,
        event,
        requestId:
          validatedRequestId(requestId) ??
          validatedRequestId(requestContext.getStore()?.requestId),
        operation,
        statusCode,
        durationMs: Number.isFinite(durationMs)
          ? Math.min(maximumDuration, Math.max(0, Math.round(durationMs)))
          : 0,
      };
      const line = JSON.stringify(record);
      // Fixed schema/values already bound size. Never truncate JSON or emit raw data.
      if (Buffer.byteLength(line, 'utf8') > 1024) return;
      if (level === 'error') this.output.error(line);
      else if (level === 'warn') this.output.warn(line);
      else this.output.log(line);
    } catch {
      this.dropped = Math.min(this.dropped + 1, Number.MAX_SAFE_INTEGER);
      // Operational telemetry is best-effort. Never recurse or affect HTTP/Audit.
    }
  }
}
