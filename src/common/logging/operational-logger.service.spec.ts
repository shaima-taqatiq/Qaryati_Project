import { OperationalLoggerService } from './operational-logger.service';
import { requestContext } from '../context/request-context';
import { person2Operation } from './person2-operation';

describe('Allowlisted operational JSON logging (no infrastructure)', () => {
  let lines: string[];
  let output: { log: jest.Mock; warn: jest.Mock; error: jest.Mock };
  let logger: OperationalLoggerService;
  beforeEach(() => {
    lines = [];
    output = {
      log: jest.fn((s) => lines.push(s)),
      warn: jest.fn((s) => lines.push(s)),
      error: jest.fn((s) => lines.push(s)),
    };
    logger = new OperationalLoggerService(output);
  });
  it.each([
    [200, 'info'],
    [400, 'info'],
    [401, 'warn'],
    [403, 'warn'],
    [404, 'info'],
    [409, 'info'],
    [415, 'info'],
    [429, 'warn'],
    [500, 'error'],
    [503, 'error'],
  ])('uses the defined severity for %s', (status, level) => {
    logger.completed('users.list', 'request-1', status as number, 12.4);
    const record = JSON.parse(lines[0]);
    expect(record).toEqual({
      timestamp: expect.any(String),
      level,
      event: 'http.request.completed',
      requestId: 'request-1',
      operation: 'users.list',
      statusCode: status,
      durationMs: 12,
    });
    expect(new Date(record.timestamp).toISOString()).toBe(record.timestamp);
    expect(lines[0].split('\n')).toHaveLength(1);
  });
  it('uses a fixed server diagnostic without any exception object', () => {
    logger.serverError('users.list', 'error-1');
    expect(JSON.parse(lines[0])).toMatchObject({
      event: 'http.server_error',
      level: 'error',
      statusCode: 500,
    });
  });
  it.each([
    'line\r\ninjected',
    'token.with.dots',
    'a'.repeat(65),
    { password: 'private' },
    null,
  ])('does not serialize unsafe request IDs (%#)', (id) => {
    logger.completed('users.list', id, 200, 0);
    expect(JSON.parse(lines[0]).requestId).toBeNull();
    expect(lines[0]).not.toMatch(/injected|token.with.dots|private|\\r|\\n/);
  });
  it.each([-1, Infinity, NaN, 1e100])('bounds duration (%s)', (duration) => {
    logger.completed('users.list', 'duration-1', 200, duration);
    const value = JSON.parse(lines[0]).durationMs;
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(86400000);
  });
  it.each([99, 600, NaN, 200.5])(
    'never emits invalid HTTP status (%s)',
    (status) => {
      logger.completed('users.list', null, status, 0);
      expect(JSON.parse(lines[0]).statusCode).toBeNull();
    },
  );
  it('identifies owned routes when Nest middleware has stripped the mounted path', () => {
    expect(
      person2Operation({
        method: 'GET',
        originalUrl: '/api/v1/users?token=PRIVATE',
        path: '/',
      }),
    ).toBe('users.list');
  });
  it('drops non-allowlisted operation names rather than sanitizing user input', () => {
    logger.completed('injected\npassword' as never, null, 200, 0);
    expect(lines).toEqual([]);
  });
  it('ignores extra runtime fields and never serializes caller objects', () => {
    (logger.completed as Function)('users.list', 'safe-1', 200, 0, false, {
      password: 'PRIVATE',
      token: 'PRIVATE',
    });
    expect(Object.keys(JSON.parse(lines[0])).sort()).toEqual(
      [
        'durationMs',
        'event',
        'level',
        'operation',
        'requestId',
        'statusCode',
        'timestamp',
      ].sort(),
    );
    expect(lines[0]).not.toContain('PRIVATE');
  });
  it('uses only the current validated ALS correlation when no ID is available', () => {
    requestContext.run({ requestId: 'context-1' }, () =>
      logger.completed('users.list', undefined, 200, 0),
    );
    expect(JSON.parse(lines[0]).requestId).toBe('context-1');
  });
  it('swallows output errors without recursively logging them', () => {
    output.error.mockImplementation(() => {
      throw new Error('sink PRIVATE');
    });
    expect(() => logger.serverError('users.list', 'safe')).not.toThrow();
    expect(logger.droppedEventCount).toBe(1);
    expect(output.error).toHaveBeenCalledTimes(1);
    expect(output.log).not.toHaveBeenCalled();
  });
  it('drops on backpressure without queuing', () => {
    const spy = jest
      .spyOn(logger as unknown as { outputReady: () => boolean }, 'outputReady')
      .mockReturnValue(false);
    try {
      logger.completed('users.list', 'safe', 200, 0);
    } finally {
      spy.mockRestore();
    }
    expect(lines).toEqual([]);
    expect(logger.droppedEventCount).toBe(1);
  });
  it.each([
    ['GET', '/api/v1/users/secret?q=PRIVATE', 'users.read'],
    ['HEAD', '/api/v1/users', 'users.list'],
    ['GET', '/api/v1/users/paginated', 'users.paginated'],
    ['PATCH', '/api/v1/users/123/role', 'users.role.update'],
    ['GET', '/api/v1/villages', undefined],
    ['POST', '/api/v1/source', undefined],
    ['GET', '/api/docs', undefined],
    ['GET', '/api/v1/users-extra', undefined],
    ['DELETE', '/api/v1/users/1', undefined],
  ])('maps only owned operations: %s %s', (method, path, expected) => {
    expect(person2Operation({ method, path })).toBe(expected);
  });
});
