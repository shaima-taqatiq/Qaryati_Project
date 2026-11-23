import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext, Script } from 'node:vm';

type EventScript = { listen: string; script: { exec: string[] } };
type Item = {
  name: string;
  item?: Item[];
  request?: {
    method: string;
    url: string;
    auth?: { type: string; bearer?: { key: string; value: string }[] };
    body?: { raw: string };
  };
  event?: EventScript[];
};
const root = join(__dirname, '..');
const collection = JSON.parse(
  readFileSync(
    join(root, 'postman/Qaryati_API_Tests.postman_collection.json'),
    'utf8',
  ),
) as { item: Item[]; event: EventScript[] };
const items = collection.item.flatMap((folder) => folder.item ?? []);
const find = (name: string) => {
  const item = items.find((candidate) => candidate.name === name);
  if (!item?.request) throw new Error('Missing request: ' + name);
  return item;
};
const selfNames = [
  'Self-role-change protection',
  'Self-deactivation protection',
  'Self-role-change protection with leading-zero ID',
  'Self-deactivation protection with leading-zero ID',
];
const tokenFor = (id: string) =>
  [
    Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'),
    Buffer.from(
      JSON.stringify({
        sub: id,
        role: 'ADMIN',
        exp: Math.floor(Date.now() / 1000) + 900,
      }),
    ).toString('base64url'),
    'offline-test-signature',
  ].join('.');

function environment() {
  return new Map<string, string>([
    ['base_url', 'http://localhost:3999/api/v1'],
    ['isolated_test_base_url', 'http://localhost:3999/api/v1'],
    ['test_environment', 'isolated-disposable'],
    ['allow_test_writes', 'true'],
    ['admin_id', '2'],
    ['admin_token', tokenFor('2')],
    ['run_tag', 'offline_run'],
    ['self_test_admin_id', '42'],
    ['self_test_admin_token', tokenFor('42')],
    ['self_test_admin_username', 'pm_self_admin_offline_run'],
    ['self_test_admin_email', 'qaryati_pm_self_admin_offline_run@example.test'],
    ['self_test_admin_password', 'offline-only-placeholder'],
    ['self_test_admin_created_run', 'offline_run'],
    ['self_test_admin_authenticated_run', 'offline_run'],
    ['self_test_admin_base_url', 'http://localhost:3999/api/v1'],
  ]);
}

// Offline execution of the real exported scripts. No HTTP client or database is used.
function execute(
  item: Item,
  values = environment(),
  options: {
    shadow?: Record<string, string>;
    response?: { code: number; body: Record<string, unknown> };
    afterResponse?: boolean;
  } = {},
) {
  const requestHeaders = new Map<string, string>();
  const persistent = new Map(
    [...values].filter(([key]) =>
      [
        'base_url',
        'allow_test_writes',
        'test_environment',
        'isolated_test_base_url',
        'fixture_village_id',
        'fixture_source_id',
        'nonexistent_record_id',
        'nonexistent_user_id',
        'admin_email',
        'admin_password',
        'expired_token',
        'invalid_token',
      ].includes(key),
    ),
  );
  let skipped = false;
  let stopped = false;
  const failures: string[] = [];
  const replace = (text: string) =>
    text.replace(/\{\{([^}]+)\}\}/g, (_, key: string) =>
      key === '$guid'
        ? '00000000-0000-4000-8000-000000000000'
        : (options.shadow?.[key] ?? values.get(key) ?? '{{' + key + '}}'),
    );
  const response = options.response ?? { code: 403, body: {} };
  const assertion = (value: unknown) => ({
    to: {
      eql: (expected: unknown) => expect(value).toEqual(expected),
      include: (expected: string) => expect(String(value)).toContain(expected),
      be: { a: (type: string) => expect(typeof value).toBe(type) },
    },
    not: {
      to: {
        have: {
          property: (key: string) => expect(value).not.toHaveProperty(key),
        },
      },
    },
  });
  const pm = {
    environment: {
      get: (key: string) => persistent.get(key),
      set: (key: string, value: string) => persistent.set(key, value),
      unset: (key: string) => persistent.delete(key),
    },
    info: { requestName: item.name },
    variables: {
      set: (key: string, value: string) => values.set(key, value),
      unset: (key: string) => values.delete(key),
      get: (key: string) => options.shadow?.[key] ?? values.get(key),
      replaceIn: replace,
    },
    request: {
      headers: {
        remove: (key: string) => requestHeaders.delete(key),
        upsert: ({ key, value }: { key: string; value: string }) =>
          requestHeaders.set(key, value),
      },
      method: item.request!.method,
      url: { toString: () => item.request!.url },
      auth: {
        type: item.request!.auth?.type,
        parameters: () => ({
          get: (key: string) =>
            item.request!.auth?.bearer?.find((p) => p.key === key)?.value,
        }),
      },
    },
    execution: {
      setNextRequest: jest.fn(),
      skipRequest: () => {
        skipped = true;
      },
    },
    expect: assertion,
    response: {
      code: response.code,
      json: () => response.body,
      headers: { get: () => 'application/json' },
      to: {
        have: { status: (code: number) => expect(response.code).toBe(code) },
      },
    },
    test: (name: string, callback: () => void) => {
      try {
        callback();
      } catch {
        failures.push(name);
      }
    },
  };
  Object.assign(pm.test, { skip: jest.fn() });
  for (const event of [...collection.event, ...(item.event ?? [])].filter(
    (e) => e.listen === 'prerequest',
  )) {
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
  if (!skipped && !stopped && options.afterResponse) {
    for (const event of (item.event ?? []).filter((e) => e.listen === 'test')) {
      runInNewContext(event.script.exec.join('\n'), { pm }, { timeout: 1000 });
    }
  }
  return { skipped, stopped, failures, values, requestHeaders };
}

describe('Postman safety before any network request', () => {
  it('blocks every potentially writing request when write opt-in is disabled', () => {
    const writes = items.filter(
      (item) =>
        item.request &&
        !['GET', 'HEAD', 'OPTIONS'].includes(item.request.method) &&
        item.request.url !== '{{base_url}}/auth/login',
    );
    expect(writes.length).toBeGreaterThan(0);
    for (const item of writes) {
      const env = environment();
      env.set('allow_test_writes', 'false');
      expect(execute(item, env).skipped).toBe(true);
    }
  });

  it.each(['test_environment', 'isolated_test_base_url'])(
    'does not accept write opt-in without explicit %s configuration',
    (key) => {
      const env = environment();
      env.delete(key);
      expect(execute(find(selfNames[0]), env).skipped).toBe(true);
    },
  );

  it('rejects an explicitly different isolated backend URL', () => {
    const env = environment();
    env.set('isolated_test_base_url', 'http://localhost:4999/api/v1');
    expect(execute(find(selfNames[0]), env).skipped).toBe(true);
  });

  it('rejects URL userinfo and cross-scope base URL overrides', () => {
    const env = environment();
    env.set('base_url', 'http://user:placeholder@localhost:3999/api/v1');
    env.set('isolated_test_base_url', env.get('base_url')!);
    expect(execute(find(selfNames[0]), env).skipped).toBe(true);
    expect(
      execute(find(selfNames[0]), environment(), {
        shadow: { base_url: 'http://localhost:4999/api/v1' },
      }).skipped,
    ).toBe(true);
  });

  describe.each(selfNames)('%s', (name) => {
    it('allows only the fresh distinct disposable ADMIN in an isolated environment', () => {
      const result = execute(find(name));
      expect(result).toMatchObject({
        skipped: false,
        stopped: false,
        failures: [],
      });
    });

    it('blocks the primary administrator, including equivalent leading-zero IDs', () => {
      const env = environment();
      env.set('self_test_admin_id', '2');
      env.set('self_test_admin_token', tokenFor('2'));
      env.set('admin_id', '0002');
      expect(execute(find(name), env).skipped).toBe(true);
    });

    it('blocks an expired disposable token before sending', () => {
      const env = environment();
      const claims = Buffer.from(
        JSON.stringify({ sub: '42', role: 'ADMIN', exp: 1 }),
      ).toString('base64url');
      env.set(
        'self_test_admin_token',
        ['offline-header', claims, 'offline-signature'].join('.'),
      );
      expect(execute(find(name), env).skipped).toBe(true);
    });

    it('blocks fixtures from an old run', () => {
      const env = environment();
      env.set('self_test_admin_created_run', 'previous_run');
      expect(execute(find(name), env).skipped).toBe(true);
    });

    it('blocks the primary administrator token even when the fixture ID is distinct', () => {
      const env = environment();
      env.set('self_test_admin_token', tokenFor('2'));
      expect(execute(find(name), env).skipped).toBe(true);
    });

    it('blocks changing the URL target to the primary administrator', () => {
      const item = JSON.parse(JSON.stringify(find(name))) as Item;
      item.request!.url = item.request!.url.replace(
        '{{self_test_admin_id}}',
        '{{admin_id}}',
      );
      expect(execute(item).skipped).toBe(true);
    });

    it('blocks changing the request bearer authentication to the primary token', () => {
      const item = JSON.parse(JSON.stringify(find(name))) as Item;
      item.request!.auth!.bearer![0].value = '{{admin_token}}';
      expect(execute(item).skipped).toBe(true);
    });

    it('blocks shadowing the disposable account ID from another variable scope', () => {
      expect(
        execute(find(name), environment(), {
          shadow: { self_test_admin_id: '2' },
        }).skipped,
      ).toBe(true);
    });

    it('invalidates the fixture login if an unsafe update succeeds unexpectedly', () => {
      const result = execute(find(name), environment(), {
        afterResponse: true,
        response: { code: 200, body: { role: 'VIEWER', enabled: false } },
      });
      expect(result.failures).toContain('HTTP 403');
      expect(result.values.has('self_test_admin_token')).toBe(false);
      expect(result.values.has('self_test_admin_authenticated_run')).toBe(
        false,
      );
    });
  });

  it('does not register an existing primary account as a freshly created fixture', () => {
    const result = execute(
      find('Setup: create disposable self-management ADMIN'),
      environment(),
      {
        afterResponse: true,
        response: {
          code: 201,
          body: { id: '2', role: 'ADMIN', enabled: true },
        },
      },
    );
    expect(result.values.has('self_test_admin_created_run')).toBe(false);
    expect(result.values.has('self_test_admin_id')).toBe(false);
    expect(result.failures).not.toHaveLength(0);
  });

  it('fails the final check if the disposable administrator was deactivated', () => {
    const result = execute(
      find('Verify disposable self-management ADMIN remains unchanged'),
      environment(),
      {
        afterResponse: true,
        response: {
          code: 200,
          body: {
            id: '42',
            username: 'pm_self_admin_offline_run',
            email: 'qaryati_pm_self_admin_offline_run@example.test',
            role: 'ADMIN',
            enabled: false,
          },
        },
      },
    );
    expect(result.failures).toContain(
      'Disposable ADMIN remains active with unchanged identity',
    );
  });

  it('creates, authenticates and checks a fresh disposable ADMIN without affecting bootstrap identity', () => {
    const env = environment();
    const originalBootstrap = env.get('admin_token');
    const fixture = {
      id: '42',
      username: 'pm_self_admin_offline_run',
      email: 'qaryati_pm_self_admin_offline_run@example.test',
      role: 'ADMIN',
      enabled: true,
    };
    const created = execute(
      find('Setup: create disposable self-management ADMIN'),
      env,
      { afterResponse: true, response: { code: 201, body: fixture } },
    );
    expect(created.failures).toEqual([]);
    expect(env.get('self_test_admin_created_run')).toBe('offline_run');
    const loggedIn = execute(
      find('Setup: login disposable self-management ADMIN'),
      env,
      {
        afterResponse: true,
        response: {
          code: 200,
          body: {
            user: fixture,
            token_type: 'Bearer',
            access_token: tokenFor('42'),
          },
        },
      },
    );
    expect(loggedIn.failures).toEqual([]);
    for (const name of selfNames) {
      const item = find(name);
      const requestPath = item
        .request!.url.replace('{{base_url}}', '/api/v1')
        .replace('{{self_test_admin_id}}', '42');
      const result = execute(item, env, {
        afterResponse: true,
        response: {
          code: 403,
          body: {
            statusCode: 403,
            code: 'FORBIDDEN',
            message: name.includes('role-change')
              ? 'You cannot change your own role'
              : 'You cannot change your own account status',
            requestId: 'offline-request',
            timestamp: new Date().toISOString(),
            path: requestPath,
          },
        },
      });
      expect(result.failures).toEqual([]);
      expect(env.has('self_test_admin_token')).toBe(true);
    }
    const final = execute(
      find('Verify disposable self-management ADMIN remains unchanged'),
      env,
      { afterResponse: true, response: { code: 200, body: fixture } },
    );
    expect(final.failures).toEqual([]);
    expect(env.get('admin_token')).toBe(originalBootstrap);
    expect(env.get('admin_id')).toBe('2');
  });

  it('blocks initial login before credentials can be sent without verified-isolation opt-in', () => {
    const values = environment();
    values.set('allow_test_writes', 'false');
    expect(execute(find('01 Successful ADMIN login'), values).skipped).toBe(
      true,
    );
  });
  it.each([
    'http://remote.example.test:3999/api/v1',
    'http://localhost/api/v1',
    'https://localhost:3999/api/v1',
    'http://user:placeholder@localhost:3999/api/v1',
  ])('rejects unsupported regression backend URL %s before login', (base) => {
    const values = environment();
    values.set('base_url', base);
    values.set('isolated_test_base_url', base);
    expect(execute(find('01 Successful ADMIN login'), values).skipped).toBe(
      true,
    );
  });
  it.each([
    ['Request ID: valid maximum length', 'A'.repeat(64)],
    ['Request ID: missing header', undefined],
    ['Request ID: invalid characters', 'invalid,request,id'],
    ['Request ID: overlong header', 'A'.repeat(65)],
  ])('sets the intended wire header for %s', (name, expected) => {
    const result = execute(find(name!));
    expect(result.skipped).toBe(false);
    expect(result.requestHeaders.get('X-Request-Id')).toBe(expected);
  });
  it('compiles every exported script and keeps generated credentials out of persistent scopes', () => {
    for (const event of [
      ...collection.event,
      ...items.flatMap((item) => item.event ?? []),
    ]) {
      const code = event.script.exec.join('\n');
      expect(() => new Script(code)).not.toThrow();
      expect(code).not.toMatch(
        /pm\.(environment|collectionVariables|globals)\.set\(/,
      );
    }
  });

  it('exports no passwords or real JWT values in the environment', () => {
    const exported = JSON.parse(
      readFileSync(
        join(root, 'postman/Qaryati_Local.postman_environment.json'),
        'utf8',
      ),
    ) as { values: { key: string; value: string }[] };
    for (const variable of exported.values) {
      if (
        /password|token|secret|api.?key/i.test(variable.key) &&
        variable.key !== 'invalid_token'
      ) {
        expect(variable.value).toBe('');
      }
    }
    expect(
      exported.values.find((v) => v.key === 'allow_test_writes')?.value,
    ).toBe('false');
    expect(
      exported.values.find((v) => v.key === 'test_environment')?.value,
    ).toBe('');
    expect(
      exported.values.find((v) => v.key === 'isolated_test_base_url')?.value,
    ).toBe('');
  });
});
