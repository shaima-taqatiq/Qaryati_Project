import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

interface ScriptEvent {
  listen: string;
  script: { exec: string[] };
}

interface RequestItem {
  name: string;
  request: {
    method: string;
    url: string;
    auth: { type: string; bearer?: { key: string; value: string }[] };
  };
  event: ScriptEvent[];
  protocolProfileBehavior: { followRedirects: boolean };
}

const collection = JSON.parse(
  readFileSync(join(__dirname, 'Qaryati_P3.postman_collection.json'), 'utf8'),
) as { item: { item: RequestItem[] }[]; event: ScriptEvent[] };
const environment = JSON.parse(
  readFileSync(
    join(__dirname, 'Qaryati_P3_Local.postman_environment.json'),
    'utf8',
  ),
) as { values: { key: string; value: string; type: string }[] };
const contract = JSON.parse(
  readFileSync(join(__dirname, '../docs/qaryati.openapi.json'), 'utf8'),
) as { paths: Record<string, Record<string, { tags?: string[] }>> };
const items = collection.item.flatMap((folder) => folder.item);
const base = 'http://127.0.0.1:39100/api/v1';
const isolatedInputs: Record<string, string> = {
  base_url: base,
  isolated_test_base_url: base,
  allow_test_writes: 'true',
  test_environment: 'isolated-disposable',
  fixture_village_id: '1',
  fixture_source_id: '2',
  other_fixture_source_id: '3',
};

function runGuard(
  values: Record<string, string | undefined> = isolatedInputs,
  shadow: Record<string, string> = {},
) {
  const skipRequest = jest.fn();
  const failures: string[] = [];
  const pm = {
    environment: { get: (key: string) => values[key] },
    variables: { get: (key: string) => shadow[key] ?? values[key] },
    execution: { skipRequest },
    expect: (value: unknown) => ({
      to: { be: { true: expect(value).toBe(true) } },
    }),
    test: (name: string, check: () => void) => {
      try {
        check();
      } catch {
        failures.push(name);
      }
    },
  };
  for (const event of collection.event.filter(
    ({ listen }) => listen === 'prerequest',
  )) {
    runInNewContext(event.script.exec.join('\n'), { pm }, { timeout: 1000 });
  }
  return { skipRequest, failures };
}

describe('P3 Postman collection', () => {
  it('covers every documented Population, Geography and History operation', () => {
    const modules = ['Population', 'Geography', 'History'];
    const documented = Object.entries(contract.paths).flatMap(
      ([path, entries]) =>
        Object.entries(entries).map(([method, operation]) => ({
          method: method.toUpperCase(),
          path,
          tags: operation.tags ?? [],
        })),
    );
    const covered = new Set<string>();
    for (const { request } of items) {
      const path = request.url
        .replace(/^\{\{base_url\}\}/, '/api/v1')
        .split('?')[0];
      const segments = path.split('/');
      const matches = documented.filter((operation) => {
        const expected = operation.path.split('/');
        return (
          operation.method === request.method &&
          expected.length === segments.length &&
          expected.every(
            (segment, index) =>
              segment.startsWith('{') || segment === segments[index],
          )
        );
      });
      expect(matches).toHaveLength(1);
      covered.add(`${matches[0].method} ${matches[0].path}`);
    }
    for (const { method, path, tags } of documented) {
      if (tags.some((tag) => modules.includes(tag))) {
        expect(covered).toContain(`${method} ${path}`);
      }
    }
  });

  it('asserts the status and response on every request and covers each required error status', () => {
    const statuses = new Set<number>();
    for (const { event, protocolProfileBehavior, request } of items) {
      const tests =
        event.find(({ listen }) => listen === 'test')?.script.exec.join('\n') ??
        '';
      const status = tests.match(/pm\.response\.to\.have\.status\((\d+)\)/);
      expect(status).toBeTruthy();
      statuses.add(Number(status?.[1]));
      expect(tests.match(/\bpm\.test\(/g)).toHaveLength(2);
      expect(tests).toContain('pm.expect(');
      expect(protocolProfileBehavior.followRedirects).toBe(false);
      if (request.auth.type === 'bearer') {
        expect(request.auth.bearer).toEqual([
          expect.objectContaining({
            key: 'token',
            value: expect.stringMatching(/^\{\{\w+_token\}\}$/),
          }),
        ]);
      }
    }
    expect([...statuses]).toEqual(
      expect.arrayContaining([400, 401, 403, 409, 422]),
    );
  });

  it('ships blank credential slots and requires explicit authorization to send requests', () => {
    const inputs = Object.fromEntries(
      environment.values.map(({ key, value }) => [key, value]),
    );
    expect(inputs.allow_test_writes).toBe('false');
    expect(inputs.isolated_test_base_url).toBe('');
    for (const value of environment.values.filter(({ key }) =>
      /_(password|email|token)$/.test(key),
    )) {
      expect(value.type).toBe('secret');
      expect(value.value).toBe('');
    }
    expect(runGuard(inputs).skipRequest).toHaveBeenCalledTimes(1);
    expect(runGuard().skipRequest).not.toHaveBeenCalled();
  });

  it.each([
    { allow_test_writes: 'false' },
    { test_environment: '' },
    { isolated_test_base_url: 'http://127.0.0.1:3000/api/v1' },
    {
      base_url: 'https://example.test/api/v1',
      isolated_test_base_url: 'https://example.test/api/v1',
    },
    { fixture_village_id: '9007199254740992' },
    { other_fixture_source_id: '2' },
  ])(
    'skips requests with unsafe or incomplete environment inputs %j',
    (override) => {
      const result = runGuard({ ...isolatedInputs, ...override });
      expect(result.skipRequest).toHaveBeenCalledTimes(1);
      expect(result.failures).toHaveLength(1);
    },
  );

  it('skips both URL and fixture ID overrides from a closer variable scope', () => {
    expect(
      runGuard(isolatedInputs, { base_url: 'https://example.test/api/v1' })
        .skipRequest,
    ).toHaveBeenCalledTimes(1);
    expect(
      runGuard(isolatedInputs, { fixture_village_id: '99' }).skipRequest,
    ).toHaveBeenCalledTimes(1);
  });
});
