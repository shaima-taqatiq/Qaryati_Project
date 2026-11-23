import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

type Item = {
  name: string;
  request: { method: string; url: string; body?: { raw: string } };
  event?: { listen: string; script: { exec: string[] } }[];
};
const collection = JSON.parse(
  readFileSync(
    join(__dirname, 'Qaryati_API_Tests.postman_collection.json'),
    'utf8',
  ),
);
const items: Item[] = collection.item.flatMap(
  (folder: { item: Item[] }) => folder.item,
);
const find = (name: string) => {
  const item = items.find((item) => item.name === name);
  if (!item) throw new Error(name);
  return item;
};
const token = (role = 'ADMIN') =>
  [
    'offline-header',
    Buffer.from(JSON.stringify({ sub: '42', role, exp: 9999999999 })).toString(
      'base64url',
    ),
    'offline-signature',
  ].join('.');
function execute(
  item: Item,
  body: unknown,
  status = 200,
  options: {
    privacy?: boolean;
    auth?: string;
    before?: boolean;
    role?: string;
  } = {},
) {
  const original = token(options.role);
  const values = new Map<string, string>([
    ['base_url', 'http://localhost:3999/api/v1'],
    ['allow_test_writes', 'true'],
    ['admin_id', '2'],
    ['admin_token', 'offline-primary-token'],
    ['managed_id', '42'],
    ['managed_token', original],
    ['managed_original_token', original],
    ['run_tag', 'quality-run'],
    ['regression_sent_request_id', 'quality-request'],
    ['managed_email', 'managed@example.test'],
    ['managed_password', 'disposable-placeholder'],
  ]);
  if (options.before) values.set('stale_jwt_before_run', 'quality-run');
  const failures: string[] = [];
  const replace = (text: string) =>
    text.replace(/\{\{([^}]+)\}\}/g, (_, key) =>
      key === '$guid'
        ? '00000000-0000-4000-8000-000000000007'
        : values.get(key) || '',
    );
  const pm = {
    variables: {
      get: (key: string) => values.get(key),
      set: (key: string, value: string) => values.set(key, value),
      unset: (key: string) => values.delete(key),
      replaceIn: replace,
    },
    environment: { get: (key: string) => values.get(key) },
    request: {
      method: item.request.method,
      url: { toString: () => item.request.url },
      auth: {
        parameters: () => ({
          get: () => options.auth || '{{managed_original_token}}',
        }),
      },
    },
    response: {
      code: status,
      json: () => body,
      headers: {
        get: (key: string) =>
          key.toLowerCase() === 'content-type'
            ? 'application/json'
            : 'quality-request',
      },
      to: {
        have: { status: (expected: number) => expect(status).toBe(expected) },
      },
    },
    expect: (value: unknown) => ({
      to: {
        eql: (expected: unknown) => expect(value).toEqual(expected),
        be: { a: (type: string) => expect(typeof value).toBe(type) },
      },
    }),
    execution: { skipRequest: jest.fn(), setNextRequest: jest.fn() },
    test: (name: string, callback: () => void) => {
      try {
        callback();
      } catch {
        failures.push(name);
      }
    },
  };
  let stopped = false;
  const events = options.privacy
    ? collection.event.filter(
        (event: { listen: string }) => event.listen === 'test',
      )
    : [
        ...(item.event || []).filter((event) => event.listen === 'prerequest'),
        ...(item.event || []).filter((event) => event.listen === 'test'),
      ];
  for (const event of events) {
    try {
      runInNewContext(
        event.script.exec.join('\n'),
        {
          pm,
          atob: (value: string) =>
            Buffer.from(value, 'base64').toString('utf8'),
        },
        { timeout: 1000 },
      );
    } catch {
      stopped = true;
      break;
    }
  }
  return {
    failures,
    values,
    stopped,
    skipped: pm.execution.skipRequest.mock.calls.length > 0,
    replace,
  };
}

describe('Postman regression quality counterexamples (offline; no HTTP/database)', () => {
  const privacyName = 'User-facing JSON excludes credential data';
  it.each([
    'password',
    'passwordHash',
    'password_hash',
    'apiKey',
    'client_secret',
    'refresh_token',
    'access_token',
    'authorization',
    'credentials',
    'privateKey',
  ])('detects nested credential field %s even in user arrays', (key) => {
    const result = execute(
      find('List users'),
      [{ id: '42', profile: { [key]: 'synthetic-sensitive-value' } }],
      200,
      { privacy: true },
    );
    expect(result.failures).toContain(privacyName);
  });
  it('allows only the documented successful-login root token', () => {
    expect(
      execute(
        find('Managed user login'),
        {
          access_token: 'offline-issued-token',
          token_type: 'Bearer',
          user: { id: '42', role: 'ADMIN' },
        },
        200,
        { privacy: true },
      ).failures,
    ).toEqual([]);
  });
  it('rejects a nested login user token despite the root exception', () => {
    expect(
      execute(
        find('Managed user login'),
        {
          access_token: 'offline-issued-token',
          user: { access_token: 'nested-leak' },
        },
        200,
        { privacy: true },
      ).failures,
    ).toContain(privacyName);
  });
  it('detects known runtime credentials copied under an innocent field name', () => {
    expect(
      execute(
        find('Get user by ID'),
        { profile: { note: 'disposable-placeholder' } },
        200,
        { privacy: true },
      ).failures,
    ).toContain(privacyName);
  });
  it('does not confuse password-validation metadata with credential values', () => {
    expect(
      execute(
        find('Invalid create input DTO'),
        {
          requestId: 'quality-request',
          fieldErrors: [{ field: 'password', message: 'too short' }],
        },
        400,
        { privacy: true },
      ).failures,
    ).toEqual([]);
  });
  it('requires successful before-state evidence and forbids a stale ADMIN token after demotion', () => {
    const before = execute(find('Original ADMIN JWT before role change'), []);
    expect(before.failures).toEqual([]);
    expect(before.values.get('stale_jwt_before_run')).toBe('quality-run');
    const after = execute(
      find('Original ADMIN JWT after demotion'),
      { code: 'FORBIDDEN' },
      403,
      { before: true },
    );
    expect(after.failures).toEqual([]);
    expect(after.stopped).toBe(false);
    const broken = execute(find('Original ADMIN JWT after demotion'), [], 200, {
      before: true,
    });
    expect(broken.failures).toContain(
      'Original ADMIN JWT is forbidden after demotion',
    );
  });
  it.each([
    { before: false },
    { before: true, auth: 'replacement-token' },
    { before: true, role: 'VIEWER' },
  ])(
    'rejects missing before-state or substituted/incorrect original claims (%#)',
    (options) => {
      expect(
        execute(
          find('Original ADMIN JWT after demotion'),
          { code: 'FORBIDDEN' },
          403,
          options,
        ).skipped,
      ).toBe(true);
    },
  );
  it('duplicates only the username, generating a fresh distinct email', () => {
    const item = find('Duplicate username with unique email');
    const result = execute(
      {
        ...item,
        event: item.event?.filter((event) => event.listen === 'prerequest'),
      },
      {},
    );
    const body = JSON.parse(result.replace(item.request.body!.raw));
    expect(body.username).toBe('pm_managed_quality-run');
    expect(body.email).not.toBe('managed@example.test');
    expect(body.email).toMatch(/@example\.test$/);
  });
  it('duplicates only the email, generating a fresh distinct username', () => {
    const item = find('Duplicate email with unique username');
    const result = execute(
      {
        ...item,
        event: item.event?.filter((event) => event.listen === 'prerequest'),
      },
      {},
    );
    const body = JSON.parse(result.replace(item.request.body!.raw));
    expect(body.email).toBe('managed@example.test');
    expect(body.username).not.toBe('pm_managed_quality-run');
    expect(body.username.length).toBeLessThanOrEqual(50);
  });
});
