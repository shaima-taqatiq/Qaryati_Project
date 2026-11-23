import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { RequestIdMiddleware } from '../middleware/request-id.middleware';
import { OperationalLoggerService } from './operational-logger.service';
import { observePerson2Completion } from './request-completion';

function fixture(path = '/api/v1/users') {
  const req = Object.assign(new EventEmitter(), {
    method: 'GET',
    path,
    headers: { 'x-request-id': 'completion-1' },
    id: 'completion-1',
  }) as unknown as Request;
  const res = Object.assign(new EventEmitter(), {
    setHeader: jest.fn(),
    statusCode: 200,
    headersSent: false,
    writableFinished: false,
  }) as unknown as Response;
  return { req, res };
}
describe('Exactly one scoped completion attempt', () => {
  let logger: OperationalLoggerService;
  let completed: jest.SpyInstance;
  beforeEach(() => {
    logger = new OperationalLoggerService({
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    });
    completed = jest.spyOn(logger, 'completed');
  });
  it.each(['finish-close', 'close-finish', 'aborted-close', 'error-response'])(
    'emits once for %s',
    (order) => {
      const { req, res } = fixture();
      observePerson2Completion(req, res, logger);
      observePerson2Completion(req, res, logger);
      if (order === 'finish-close' || order === 'error-response') {
        Object.assign(res, {
          writableFinished: true,
          headersSent: true,
          statusCode: order === 'error-response' ? 500 : 200,
        });
        res.emit('finish');
        res.emit('close');
      } else if (order === 'aborted-close') {
        req.emit('aborted');
        res.emit('close');
      } else {
        res.emit('close');
        res.emit('finish');
      }
      expect(completed).toHaveBeenCalledTimes(1);
      expect(res.listenerCount('finish')).toBe(0);
      expect(res.listenerCount('close')).toBe(0);
      expect(req.listenerCount('aborted')).toBe(0);
    },
  );
  it('does not claim status 200 for a connection aborted before headers', () => {
    const { req, res } = fixture();
    observePerson2Completion(req, res, logger);
    req.emit('aborted');
    expect(completed).toHaveBeenCalledWith(
      'users.list',
      'completion-1',
      null,
      expect.any(Number),
      true,
    );
  });
  it('keeps the captured ID even outside or after replacement of request context', () => {
    const { req, res } = fixture();
    observePerson2Completion(req, res, logger);
    req.id = 'replacement';
    res.emit('close');
    expect(completed.mock.calls[0][1]).toBe('completion-1');
  });
  it('does not observe teammates, docs, or unsupported operations', () => {
    const { req, res } = fixture('/api/v1/villages');
    observePerson2Completion(req, res, logger);
    expect(res.listenerCount('close')).toBe(0);
    res.emit('close');
    expect(completed).not.toHaveBeenCalled();
  });
  it('preserves next, headers and the response even with a faulty injected logger', () => {
    completed.mockImplementation(() => {
      throw Error('broken logger');
    });
    const { req, res } = fixture();
    const next = jest.fn();
    new RequestIdMiddleware(logger).use(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', 'completion-1');
    expect(() => res.emit('close')).not.toThrow();
  });
});
