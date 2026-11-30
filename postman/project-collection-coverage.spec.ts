import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

interface ScriptEvent {
  listen: string;
  script: { exec: string[] };
}

interface Item {
  name: string;
  item?: Item[];
  request?: {
    method: string;
    url: string | { raw: string };
    auth?: { type: string; bearer?: { key: string; value: string }[] };
    body?: { raw?: string };
  };
  event?: ScriptEvent[];
  protocolProfileBehavior?: { followRedirects?: boolean };
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(join(__dirname, file), 'utf8')) as T;
}

const contract = readJson<{
  paths: Record<string, Record<string, { tags?: string[] }>>;
}>('../docs/qaryati.openapi.json');
const httpMethods = new Set([
  'get',
  'head',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'trace',
]);
const operations = Object.entries(contract.paths).flatMap(([path, entries]) =>
  Object.entries(entries)
    .filter(([method]) => httpMethods.has(method))
    .map(([method, operation]) => ({
      key: `${method.toUpperCase()} ${path}`,
      method: method.toUpperCase(),
      path,
      segments: path.split('/'),
      parameters: path.match(/\{/g)?.length ?? 0,
      tags: operation.tags ?? [],
    })),
);

function requests(
  items: Item[],
): (Item & { request: NonNullable<Item['request']> })[] {
  return items.flatMap((item) =>
    item.request
      ? [{ ...item, request: item.request }]
      : requests(item.item ?? []),
  );
}

const collectionSuffix = '.postman_collection.json';
const collections = new Map(
  readdirSync(__dirname)
    .filter((file) => file.endsWith(collectionSuffix))
    .map((file) => [
      file.slice(0, -collectionSuffix.length),
      readJson<{ item: Item[]; event?: ScriptEvent[] }>(file),
    ]),
);
const unmapped: string[] = [];
const coverage = new Map<string, Set<string>>();
for (const [name, collection] of collections) {
  const covered = new Set<string>();
  for (const item of requests(collection.item)) {
    const { method, url } = item.request;
    const path = (typeof url === 'string' ? url : url.raw)
      .replace(/^\{\{base_url\}\}/, '/api/v1')
      .replace(/^\{\{base_origin\}\}/, '')
      .split(/[?#]/)[0];
    const actual = path.split('/');
    const matched = operations
      .filter(
        (operation) =>
          operation.method === method &&
          operation.segments.length === actual.length &&
          operation.segments.every((segment, index) =>
            segment.startsWith('{')
              ? Boolean(actual[index])
              : segment === actual[index],
          ),
      )
      .sort((a, b) => a.parameters - b.parameters);
    if (!matched.length || matched[0].parameters === matched[1]?.parameters) {
      unmapped.push(`${name} / ${item.name} (${method} ${path})`);
    } else {
      covered.add(matched[0].key);
    }
  }
  coverage.set(name, covered);
}

describe('project-wide Postman coverage', () => {
  it('maps every request to a single documented operation and covers the entire contract', () => {
    expect(operations).toHaveLength(84);
    expect(unmapped).toEqual([]);
    const covered = new Set(
      [...coverage.values()].flatMap((keys) => [...keys]),
    );
    expect(
      operations.filter(({ key }) => !covered.has(key)).map(({ key }) => key),
    ).toEqual([]);
  });

  it('covers the Village Administration routes in their own collection', () => {
    const tags = [
      'Village Names',
      'Name Origins',
      'Governorates',
      'Local Authorities',
    ];
    const expected = operations.filter((op) =>
      op.tags.some((tag) => tags.includes(tag)),
    );
    expect(expected).toHaveLength(15);
    expect(coverage.get('Qaryati_VillageAdmin')).toEqual(
      new Set([...expected.map(({ key }) => key), 'POST /api/v1/auth/login']),
    );
  });

  it('covers the browser session routes and application root in the Browser Auth collection', () => {
    const expected = operations.filter(
      ({ path }) => path === '/' || path.startsWith('/api/v1/auth/browser/'),
    );
    expect(expected).toHaveLength(5);
    expect(coverage.get('Qaryati_BrowserAuth')).toEqual(
      new Set(expected.map(({ key }) => key)),
    );
  });
});

describe.each(['Qaryati_VillageAdmin', 'Qaryati_BrowserAuth'])(
  '%s safety and quality',
  (name) => {
    const collection = collections.get(name)!;
    const { values } = readJson<{
      values: { key: string; value: string; type: string }[];
    }>(`${name}_Local.postman_environment.json`);
    const defaults = Object.fromEntries(
      values.map(({ key, value }) => [key, value]),
    );
    const base = 'http://127.0.0.1:39100';
    const isolatedInputs = {
      ...defaults,
      base_origin: base,
      base_url: `${base}/api/v1`,
      isolated_test_base_url: `${base}/api/v1`,
      allow_test_writes: 'true',
      test_environment: 'isolated-disposable',
      fixture_village_id: '1',
      fixture_source_id: '2',
    };

    function runGuard(
      environment: Record<string, string>,
      shadow: Record<string, string> = {},
    ) {
      const skipRequest = jest.fn();
      const failures: string[] = [];
      const pm = {
        environment: { get: (key: string) => environment[key] },
        variables: { get: (key: string) => shadow[key] ?? environment[key] },
        execution: { skipRequest },
        test: (label: string, check: () => void) => {
          try {
            check();
          } catch {
            failures.push(label);
          }
        },
        expect: (value: unknown) => ({
          to: { be: { true: expect(value).toBe(true) } },
        }),
      };
      for (const event of collection.event?.filter(
        ({ listen }) => listen === 'prerequest',
      ) ?? []) {
        runInNewContext(
          event.script.exec.join('\n'),
          { pm },
          { timeout: 1000 },
        );
      }
      return { skipRequest, failures };
    }

    it('ships blank credentials and allows the isolated and explicitly opted-in target', () => {
      const credentials = values.filter(({ key }) =>
        /_(email|password|token)$/.test(key),
      );
      expect(credentials.length).toBeGreaterThan(0);
      for (const { type, value } of credentials) {
        expect(type).toBe('secret');
        expect(value).toBe('');
      }
      expect(defaults.allow_test_writes).toBe('false');
      expect(runGuard(isolatedInputs).skipRequest).not.toHaveBeenCalled();
    });

    it('skips by default and rejects mismatched or shadowed destinations', () => {
      const results = [
        runGuard(defaults),
        runGuard({ ...isolatedInputs, base_origin: 'http://127.0.0.1:3000' }),
        runGuard({
          ...isolatedInputs,
          isolated_test_base_url: 'http://127.0.0.1:3000/api/v1',
        }),
        runGuard(isolatedInputs, { base_origin: 'https://example.test' }),
        runGuard(isolatedInputs, { base_url: 'https://example.test/api/v1' }),
      ];
      for (const result of results) {
        expect(result.skipRequest).toHaveBeenCalledTimes(1);
        expect(result.failures).toHaveLength(1);
      }
    });

    it('asserts status and response for each request using variable-based authentication', () => {
      for (const item of requests(collection.item)) {
        const checks =
          item.event
            ?.find(({ listen }) => listen === 'test')
            ?.script.exec.join('\n') ?? '';
        expect(checks.match(/\bpm\.test\(/g)).toHaveLength(2);
        expect(checks).toMatch(/pm\.response\.to\.have\.status\(\d+\)/);
        expect(checks).toContain('pm.expect(');
        expect(item.protocolProfileBehavior?.followRedirects).toBe(false);
        if (item.request.auth?.type === 'bearer') {
          expect(item.request.auth.bearer).toEqual([
            expect.objectContaining({
              key: 'token',
              value: expect.stringMatching(/^\{\{\w+_token\}\}$/),
            }),
          ]);
        }
        if (
          item.request.method === 'POST' &&
          String(item.request.url).endsWith('/login')
        ) {
          const body = JSON.parse(item.request.body?.raw ?? '{}');
          for (const key of ['email', 'password']) {
            if (body[key])
              expect(body[key]).toMatch(
                new RegExp(`^\\{\\{\\w+_${key}\\}\\}$`),
              );
          }
        }
      }
    });
  },
);
