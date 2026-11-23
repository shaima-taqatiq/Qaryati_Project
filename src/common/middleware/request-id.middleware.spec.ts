import type { Request, Response } from 'express';
import { RequestIdMiddleware } from './request-id.middleware';
import { requestContext } from '../context/request-context';

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('Request ID validation and request context isolation', () => {
  const middleware = new RequestIdMiddleware();
  const invoke = (value: unknown) => {
    const req = { headers: { 'x-request-id': value } } as unknown as Request;
    const setHeader = jest.fn();
    let context: string | undefined;
    middleware.use(req, { setHeader } as unknown as Response, () => {
      context = requestContext.getStore()?.requestId;
    });
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', req.id);
    expect(context).toBe(req.id);
    expect(requestContext.getStore()).toBeUndefined();
    return req.id;
  };
  it.each(['demo-123_A', 'a', 'a'.repeat(64)])(
    'preserves a valid opaque ID (%s)',
    (value) => {
      expect(invoke(value)).toBe(value);
    },
  );
  it.each([
    undefined,
    '',
    'a'.repeat(65),
    'with space',
    'comma,joined',
    'line\r\nbreak',
    'token.with.dots',
    'trailing\n',
    '_starts-underscore',
    '<script>',
    '\u0642\u0631\u064a\u0629',
    ['one', 'two'],
    42,
    null,
  ])('replaces missing/unsafe IDs with a secure UUID (%#)', (value) => {
    expect(invoke(value)).toMatch(uuid);
  });
  it('generates independent IDs for requests without an incoming ID', () => {
    expect(invoke(undefined)).not.toBe(invoke(undefined));
  });
  it('keeps overlapping asynchronous requests isolated', async () => {
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = 0;
    const run = (id: string) =>
      new Promise<string | undefined>((resolve, reject) => {
        middleware.use(
          { headers: { 'x-request-id': id } } as unknown as Request,
          { setHeader: jest.fn() } as unknown as Response,
          () => {
            if (++entered === 2) release();
            void ready
              .then(async () => {
                await new Promise<void>((done) => setImmediate(done));
                resolve(requestContext.getStore()?.requestId);
              })
              .catch(reject);
          },
        );
      });
    expect(
      await Promise.all([run('parallel-one'), run('parallel-two')]),
    ).toEqual(['parallel-one', 'parallel-two']);
    expect(requestContext.getStore()).toBeUndefined();
  });
});
