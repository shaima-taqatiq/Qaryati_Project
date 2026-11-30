const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const PROJECT = 'qaryati-integration';
const DATABASE = 'qaryati_docker_test';
const BASE = 'http://127.0.0.1:3000';
const tag = crypto.randomBytes(5).toString('hex');
const results = [];
let token;
let villageId;

function docker(...args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function sql(query) {
  return docker(
    'compose',
    '-p',
    PROJECT,
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'qaryati',
    '-d',
    DATABASE,
    '-v',
    'ON_ERROR_STOP=1',
    '-Atc',
    query,
  );
}

function check(label, condition) {
  results.push({
    label,
    status: condition ? 'PASS' : 'FAIL',
  });

  console.log(`${condition ? 'PASS' : 'FAIL'} | ${label}`);

  if (!condition) throw new Error(label);
}

function enumValue(file, name) {
  const values = Object.values(
    require(path.resolve('dist', file))[name],
  ).filter((value) => typeof value === 'string');

  if (!values.length) throw new Error(`Missing enum: ${name}`);

  return values[0];
}

async function api(method, route, expected, body, authenticated = true) {
  const headers = {};

  if (authenticated && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(BASE + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });

  check(
    `${method} ${route}: expected ${expected}, actual ${response.status}`,
    response.status === expected,
  );

  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

function safeId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error('Invalid response ID');
  }
  return id;
}

async function crud(route, body, changes) {
  const created = await api('POST', route, 201, body);
  const id = safeId(created.id);

  await api('GET', route, 200);
  await api('GET', `${route}/${id}`, 200);

  const updated = await api('PUT', `${route}/${id}`, 200, {
    ...body,
    ...changes,
    version: created.version,
  });

  check(
    `${route}: version incremented`,
    Number(updated.version) === Number(created.version) + 1,
  );

  const readback = await api('GET', `${route}/${id}`, 200);

  for (const [key, value] of Object.entries(changes)) {
    check(`${route}: persisted ${key}`, readback[key] === value);
  }

  await api('DELETE', `${route}/${id}?version=${updated.version}`, 204);

  await api('GET', `${route}/${id}`, 404);
}

async function main() {
  check(
    'Explicit permission for isolated test writes',
    process.argv.includes('--allow-test-writes'),
  );

  const password = process.env.QARYATI_DOCKER_TEST_PASSWORD;
  if (!password) throw new Error('Test password required');

  const apiId = docker('compose', '-p', PROJECT, 'ps', '-q', 'api');

  const pgId = docker('compose', '-p', PROJECT, 'ps', '-q', 'postgres');

  check('Docker containers exist', Boolean(apiId && pgId));

  const [app, pg] = JSON.parse(docker('inspect', apiId, pgId));

  for (const container of [app, pg]) {
    check(
      'Isolated Compose project',
      container.Config.Labels['com.docker.compose.project'] === PROJECT,
    );

    check('Container running', container.State.Running);
  }

  check('PostgreSQL healthy', pg.State.Health?.Status === 'healthy');

  check(
    'API targets isolated PostgreSQL',
    app.Config.Env.includes(`DB_DATABASE=${DATABASE}`) &&
      app.Config.Env.includes('DB_HOST=postgres') &&
      app.Config.Env.includes('DB_PORT=5432'),
  );

  check(
    'API loopback binding',
    app.NetworkSettings.Ports['3000/tcp']?.length === 1 &&
      app.NetworkSettings.Ports['3000/tcp'][0].HostIp === '127.0.0.1' &&
      app.NetworkSettings.Ports['3000/tcp'][0].HostPort === '3000',
  );

  check(
    'PostgreSQL isolated volume',
    pg.Mounts.some(
      (m) =>
        m.Name === `${PROJECT}_qaryati_postgres_data` &&
        m.Destination === '/var/lib/postgresql/data',
    ),
  );

  check('Database identity', sql('SELECT current_database()') === DATABASE);

  check('Eight migrations', sql('SELECT count(*) FROM migrations') === '8');

  const login = await api(
    'POST',
    '/api/v1/auth/login',
    200,
    { email: 'dockeradmin@example.com', password },
    false,
  );

  token = login.access_token;
  check('ADMIN token issued', Boolean(token));

  await api('GET', '/governorates', 200);
  await api('GET', '/governorates/1', 200);
  await api('GET', '/governorates/0', 400);

  const governorate = await api('POST', '/governorates', 201, {
    nameAr: `Docker Governorate ${tag}`,
    nameEn: `Docker Governorate ${tag}`,
  });

  const governorateId = safeId(governorate.id);

  await api('PUT', `/governorates/${governorateId}`, 200, {
    nameEn: `Updated Governorate ${tag}`,
  });

  await api('GET', '/local-authorities', 200);

  const authority = await api('POST', '/local-authorities', 201, {
    governorateId,
    nameAr: `Docker Authority ${tag}`,
    nameEn: `Docker Authority ${tag}`,
    authorityType: 'VILLAGE_COUNCIL',
  });

  const authorityId = safeId(authority.id);

  await api('GET', `/local-authorities/${authorityId}`, 200);

  await api('PUT', `/local-authorities/${authorityId}`, 200, {
    nameEn: `Updated Authority ${tag}`,
  });

  await api('GET', `/local-authorities?governorateId=${governorateId}`, 200);

  const sourceBody = {
    title: `Docker Source ${tag}`,
    sourceType: enumValue('source/entities/source.entity.js', 'SourceType'),
  };

  const source = await api('POST', '/api/v1/sources', 201, sourceBody);
  const sourceId = safeId(source.id);

  await api('GET', '/api/v1/sources', 200);
  await api('GET', `/api/v1/sources/${sourceId}`, 200);

  await api('PUT', `/api/v1/sources/${sourceId}`, 200, {
    ...sourceBody,
    title: `Updated Source ${tag}`,
    version: source.version,
  });

  const village = await api('POST', '/api/v1/villages', 201, {
    slug: `docker-modules-${tag}`,
    nameAr: `Docker Village ${tag}`,
    nameEn: `Docker Village ${tag}`,
    governorateId,
    localAuthorityId: authorityId,
  });

  villageId = safeId(village.id);
  const root = `/api/v1/villages/${villageId}`;

  await crud(
    `${root}/cultural-elements`,
    {
      category: enumValue(
        'cultural-element/entities/cultural-element-category.enum.js',
        'CulturalElementCategory',
      ),
      name: `Culture ${tag}`,
      sourceId,
    },
    {
      name: `Updated Culture ${tag}`,
    },
  );

  await crud(
    `${root}/economic-activities`,
    {
      category: enumValue(
        'economic-activity/entities/economic-activity.entity.js',
        'EconomicActivityCategory',
      ),
      name: `Economy ${tag}`,
    },
    {
      name: `Updated Economy ${tag}`,
    },
  );

  await crud(
    `${root}/facilities`,
    {
      facilityType: enumValue(
        'facility/entities/facility.entity.js',
        'FacilityType',
      ),
      name: `Facility ${tag}`,
    },
    {
      name: `Updated Facility ${tag}`,
    },
  );

  await crud(
    `${root}/landmarks`,
    {
      landmarkType: enumValue(
        'landmark/entities/landmark-type.enum.js',
        'LandmarkType',
      ),
      name: `Landmark ${tag}`,
      sourceId,
    },
    {
      name: `Updated Landmark ${tag}`,
    },
  );

  const name = await api('POST', `${root}/names`, 201, {
    name: `Village Name ${tag}`,
    language: 'ar',
    nameType: enumValue('village/entities/names/name-type.enum.js', 'NameType'),
    sourceId,
  });

  const nameId = safeId(name.id);

  await api('GET', `${root}/names`, 200);

  await api('PUT', `${root}/names/${nameId}`, 200, {
    name: `Updated Name ${tag}`,
    version: name.version,
  });

  const origin = await api('POST', `${root}/name-origins`, 201, {
    meaning: `Origin ${tag}`,
    explanation: 'Docker integration fixture',
    sourceId,
  });

  const originId = safeId(origin.id);

  await api('GET', `${root}/name-origins`, 200);

  await api('PUT', `${root}/name-origins/${originId}`, 200, {
    meaning: `Updated Origin ${tag}`,
    version: origin.version,
  });

  await api(
    'PATCH',
    `/api/v1/verification/village-names/${nameId}/status`,
    400,
    { status: 'INVALID_STATUS' },
  );

  await api(
    'PATCH',
    `/api/v1/verification/name-origins/${originId}/status`,
    400,
    { status: 'INVALID_STATUS' },
  );

  const overview = await api('PUT', `${root}/history/overview`, 201, {
    overview: `Historical overview ${tag}`,
    sourceId,
  });

  await api('GET', `${root}/history/overview`, 200);

  await api('PUT', `${root}/history/overview`, 200, {
    overview: `Updated overview ${tag}`,
    sourceId,
    version: overview.version,
  });

  // Geography
  await api('GET', `${root}/nearby-places`, 200);

  await api('GET', '/api/v1/villages/0/nearby-places', 400);

  await api('GET', '/api/v1/villages/0/location', 400);

  // Geocoding validation without external network calls
  await api('GET', '/api/v1/villages/0/location/candidates', 400);

  // Audit and database persistence
  await api('GET', '/api/v1/audit-logs', 200);

  check(
    'Village fixture persisted in PostgreSQL',
    sql(`SELECT count(*) FROM village WHERE id=${villageId}`) === '1',
  );

  check(
    'Name origin persisted in PostgreSQL',
    sql(`SELECT count(*) FROM name_origin WHERE id=${originId}`) === '1',
  );

  check(
    'Village name persisted in PostgreSQL',
    sql(`SELECT count(*) FROM village_name WHERE id=${nameId}`) === '1',
  );
}

(async () => {
  let error = null;

  try {
    await main();
  } catch (e) {
    error = e.message;
    process.exitCode = 1;
    console.error('FAILED:', error);
  } finally {
    if (token) {
      try {
        await api('POST', '/api/v1/auth/logout', 204);
        await api('GET', '/api/v1/users', 401);
      } catch {
        error ||= 'Session cleanup failed';
        process.exitCode = 1;
      }
    }

    const directory = path.resolve(
      '.tmp',
      'validation',
      `docker-modules-${tag}`,
    );

    fs.mkdirSync(directory, { recursive: true });

    const report = {
      status: error ? 'FAIL' : 'PASS',
      timestamp: new Date().toISOString(),
      composeProject: PROJECT,
      database: DATABASE,
      total: results.length,
      passed: results.filter((r) => r.status === 'PASS').length,
      failed: results.filter((r) => r.status === 'FAIL').length,
      error,
      fixtureVillageId: villageId,
      fixturesRetained: true,
      externalGeocodingTested: false,
      productionClaim: false,
      results,
    };

    fs.writeFileSync(
      path.join(directory, 'summary.json'),
      JSON.stringify(report, null, 2),
    );

    console.log('\n========== SUMMARY ==========');
    console.log('Status:', report.status);
    console.log('Total:', report.total);
    console.log('Passed:', report.passed);
    console.log('Failed:', report.failed);
    console.log('Report:', path.join(directory, 'summary.json'));
  }
})();
