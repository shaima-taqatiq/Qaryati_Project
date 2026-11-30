const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const BASE = 'http://127.0.0.1:3000/api/v1';
const PROJECT = 'qaryati-integration';
const DATABASE = 'qaryati_docker_test';
const EMAIL = 'dockeradmin@example.com';
const PASSWORD = process.env.QARYATI_DOCKER_TEST_PASSWORD;

const tag = crypto.randomBytes(6).toString('hex');
const results = [];
const startedAt = new Date().toISOString();

let adminToken;
let viewerToken;

function check(name, condition) {
  results.push({
    name,
    status: condition ? 'PASS' : 'FAIL',
  });

  console.log(`${condition ? 'PASS' : 'FAIL'} | ${name}`);

  if (!condition) {
    throw new Error(name);
  }
}

function docker(args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    timeout: 30000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function sql(query) {
  return docker([
    'compose',
    '-p',
    PROJECT,
    'exec',
    '-T',
    'postgres',
    'psql',
    '-X',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'qaryati',
    '-d',
    DATABASE,
    '-At',
    '-c',
    query,
  ]);
}

function safeId(value) {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error('Invalid fixture ID');
  }

  return id;
}

async function request(name, method, endpoint, expected, token, body) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(BASE + endpoint, {
    method,
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  check(
    `${name}: HTTP ${expected} (actual ${response.status})`,
    response.status === expected,
  );

  const text = await response.text();

  return {
    body: text ? JSON.parse(text) : null,
    requestId: response.headers.get('x-request-id'),
  };
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--allow-test-writes') {
    throw new Error('Explicit approval required');
  }

  if (!PASSWORD) {
    throw new Error('Missing test password');
  }

  // Verify the exact Docker environment before writes.
  const apiId = docker(['compose', '-p', PROJECT, 'ps', '-q', 'api']);

  const pgId = docker(['compose', '-p', PROJECT, 'ps', '-q', 'postgres']);

  check('Docker API container exists', !!apiId);
  check('Docker PostgreSQL container exists', !!pgId);

  const api = JSON.parse(docker(['inspect', apiId]))[0];

  const pg = JSON.parse(docker(['inspect', pgId]))[0];

  check(
    'API belongs to isolated Compose project',
    api.Config.Labels['com.docker.compose.project'] === PROJECT,
  );

  check(
    'PostgreSQL belongs to isolated Compose project',
    pg.Config.Labels['com.docker.compose.project'] === PROJECT,
  );

  check('Both containers running', api.State.Running && pg.State.Running);

  check('PostgreSQL healthy', pg.State.Health?.Status === 'healthy');

  check(
    'API targets isolated database',
    api.Config.Env.includes(`DB_DATABASE=${DATABASE}`) &&
      api.Config.Env.includes('DB_HOST=postgres') &&
      api.Config.Env.includes('DB_PORT=5432'),
  );

  const apiPorts = api.NetworkSettings.Ports['3000/tcp'];
  const pgPorts = pg.NetworkSettings.Ports['5432/tcp'];

  check(
    'API published on loopback only',
    apiPorts?.length === 1 &&
      apiPorts[0].HostIp === '127.0.0.1' &&
      apiPorts[0].HostPort === '3000',
  );

  check(
    'PostgreSQL published on isolated loopback port',
    pgPorts?.length === 1 &&
      pgPorts[0].HostIp === '127.0.0.1' &&
      pgPorts[0].HostPort === '55433',
  );

  check(
    'Isolated PostgreSQL volume',
    pg.Mounts.some(
      (m) =>
        m.Name === 'qaryati-integration_qaryati_postgres_data' &&
        m.Destination === '/var/lib/postgresql/data',
    ),
  );

  check('Database identity', sql('SELECT current_database();') === DATABASE);

  check(
    'Eight migrations applied',
    sql('SELECT COUNT(*) FROM migrations;') === '8',
  );

  check(
    'Bootstrap ADMIN exists',
    sql(
      'SELECT COUNT(*) FROM app_user ' +
        "WHERE email='dockeradmin@example.com' " +
        "AND role='ADMIN' AND enabled=true;",
    ) === '1',
  );

  // Authentication
  await request('Anonymous access rejected', 'GET', '/users', 401);

  await request('Invalid login rejected', 'POST', '/auth/login', 401, null, {
    email: EMAIL,
    password: crypto.randomBytes(24).toString('hex'),
  });

  const login = await request('ADMIN login', 'POST', '/auth/login', 200, null, {
    email: EMAIL,
    password: PASSWORD,
  });

  adminToken = login.body.access_token;

  check('Access token issued', !!adminToken);

  await request('ADMIN users read', 'GET', '/users', 200, adminToken);

  await request('Villages list', 'GET', '/villages', 200, adminToken);

  // Disposable source fixture.
  const sourceId = safeId(
    sql(
      `INSERT INTO source(title,source_type)
     VALUES('Docker integration ${tag}','OTHER')
     RETURNING id;`.replace(/;$/, '') + ';',
    ).split('\n')[0],
  );

  check('Source fixture created', sourceId > 0);

  const governorateId = safeId(
    sql('SELECT id FROM governorate ORDER BY id LIMIT 1;'),
  );

  // Village validation and CRUD.
  const villageInput = {
    slug: `docker-test-${tag}`,
    nameAr: 'Docker integration village',
    nameEn: 'Docker integration village',
    governorateId,
  };

  await request(
    'Invalid village rejected',
    'POST',
    '/villages',
    400,
    adminToken,
    { ...villageInput, nameAr: '   ' },
  );

  const createdVillage = await request(
    'Create village',
    'POST',
    '/villages',
    201,
    adminToken,
    villageInput,
  );

  const villageId = safeId(createdVillage.body.id);
  const villagePath = `/villages/${villageId}`;

  const village = await request(
    'Read village',
    'GET',
    villagePath,
    200,
    adminToken,
  );

  const updatedVillage = await request(
    'Update village',
    'PUT',
    villagePath,
    200,
    adminToken,
    {
      nameAr: 'Updated Docker village',
      nameEn: 'Updated Docker village',
      governorateId,
      version: Number(village.body.version),
    },
  );

  check(
    'Village version incremented',
    Number(updatedVillage.body.version) === Number(village.body.version) + 1,
  );

  check(
    'Village update persisted in PostgreSQL',
    sql(`SELECT name_en FROM village WHERE id=${villageId};`) ===
      'Updated Docker village',
  );

  // Population.
  const populationPath = `${villagePath}/population`;

  const populationInput = {
    populationValue: 1200,
    referenceYear: 2020,
    sourceId,
    note: 'Docker integration test',
  };

  await request(
    'Negative population rejected',
    'POST',
    populationPath,
    400,
    adminToken,
    { ...populationInput, populationValue: -1 },
  );

  const population = await request(
    'Create population',
    'POST',
    populationPath,
    201,
    adminToken,
    populationInput,
  );

  const populationId = safeId(population.body.id);

  await request('Read population list', 'GET', populationPath, 200, adminToken);

  const updatedPopulation = await request(
    'Update population',
    'PUT',
    `${populationPath}/${populationId}`,
    200,
    adminToken,
    {
      populationValue: 1500,
      version: Number(population.body.version),
    },
  );

  check(
    'Population version incremented',
    Number(updatedPopulation.body.version) ===
      Number(population.body.version) + 1,
  );

  check(
    'Population update persisted',
    sql(
      `SELECT population_value FROM population_record
       WHERE id=${populationId};`,
    ) === '1500',
  );

  // Historical events.
  const historyPath = `${villagePath}/history/events`;

  const eventInput = {
    title: 'Docker historical event',
    description: 'Disposable integration fixture',
    yearFrom: 1900,
    yearTo: 1910,
    sourceId,
  };

  const event = await request(
    'Create historical event',
    'POST',
    historyPath,
    201,
    adminToken,
    eventInput,
  );

  const eventId = safeId(event.body.id);

  await request(
    'Read historical event',
    'GET',
    `${historyPath}/${eventId}`,
    200,
    adminToken,
  );

  await request(
    'Read historical timeline',
    'GET',
    historyPath,
    200,
    adminToken,
  );

  const updatedEvent = await request(
    'Update historical event',
    'PUT',
    `${historyPath}/${eventId}`,
    200,
    adminToken,
    {
      title: 'Updated Docker event',
      description: 'Updated integration fixture',
      yearFrom: 1900,
      yearTo: 1920,
      version: Number(event.body.version),
    },
  );

  check(
    'Historical event version incremented',
    Number(updatedEvent.body.version) === Number(event.body.version) + 1,
  );

  check(
    'Historical update persisted',
    sql(
      `SELECT title FROM historical_event
       WHERE id=${eventId};`,
    ) === 'Updated Docker event',
  );

  // RBAC.
  const viewerEmail = `docker-viewer-${tag}@example.test`;
  const viewerPassword = crypto.randomBytes(24).toString('hex');

  const viewer = await request(
    'Create VIEWER',
    'POST',
    '/users',
    201,
    adminToken,
    {
      username: `docker-viewer-${tag}`,
      email: viewerEmail,
      password: viewerPassword,
      role: 'VIEWER',
    },
  );

  check(
    'VIEWER response excludes credentials',
    !('password' in viewer.body) &&
      !('passwordHash' in viewer.body) &&
      !('password_hash' in viewer.body),
  );

  check(
    'User creation has request ID',
    /^[A-Za-z0-9_-]{1,64}$/.test(viewer.requestId || ''),
  );

  check(
    'User creation audit correlated',
    sql(
      `SELECT COUNT(*) FROM audit_log
       WHERE request_id='${viewer.requestId}'
       AND entity_type='AppUser'
       AND action='CREATE';`,
    ) === '1',
  );

  const viewerLogin = await request(
    'VIEWER login',
    'POST',
    '/auth/login',
    200,
    null,
    {
      email: viewerEmail,
      password: viewerPassword,
    },
  );

  viewerToken = viewerLogin.body.access_token;

  check('VIEWER token issued', !!viewerToken);

  await request(
    'VIEWER can read villages',
    'GET',
    '/villages',
    200,
    viewerToken,
  );

  await request(
    'VIEWER cannot access users',
    'GET',
    '/users',
    403,
    viewerToken,
  );

  await request(
    'VIEWER cannot create village',
    'POST',
    '/villages',
    403,
    viewerToken,
    {
      ...villageInput,
      slug: `denied-${tag}`,
    },
  );

  await request(
    'VIEWER cannot create population',
    'POST',
    populationPath,
    403,
    viewerToken,
    populationInput,
  );

  await request(
    'VIEWER cannot create historical event',
    'POST',
    historyPath,
    403,
    viewerToken,
    eventInput,
  );

  check(
    'Denied village write not persisted',
    sql(
      `SELECT COUNT(*) FROM village
       WHERE slug='denied-${tag}';`,
    ) === '0',
  );

  await request('VIEWER logout', 'POST', '/auth/logout', 204, viewerToken);

  await request(
    'Revoked VIEWER token rejected',
    'GET',
    '/villages',
    401,
    viewerToken,
  );

  viewerToken = undefined;

  await request(
    'Delete historical event',
    'DELETE',
    `${historyPath}/${eventId}?version=${Number(updatedEvent.body.version)}`,
    204,
    adminToken,
  );

  await request(
    'Deleted historical event returns 404',
    'GET',
    `${historyPath}/${eventId}`,
    404,
    adminToken,
  );

  await request(
    'Delete population',
    'DELETE',
    `${populationPath}/${populationId}?version=${Number(updatedPopulation.body.version)}`,
    204,
    adminToken,
  );

  check(
    'Population deleted from PostgreSQL',
    sql(
      `SELECT COUNT(*) FROM population_record
       WHERE id=${populationId};`,
    ) === '0',
  );

  await request('Delete village', 'DELETE', villagePath, 204, adminToken);

  await request(
    'Deleted village returns 404',
    'GET',
    villagePath,
    404,
    adminToken,
  );

  await request('ADMIN logout', 'POST', '/auth/logout', 204, adminToken);

  await request(
    'Revoked ADMIN token rejected',
    'GET',
    '/users',
    401,
    adminToken,
  );

  adminToken = undefined;
}

(async () => {
  let failure = null;

  try {
    await main();
  } catch {
    failure = 'Execution stopped; raw errors omitted.';
    console.error(failure);
    process.exitCode = 1;
  } finally {
    for (const token of [viewerToken, adminToken]) {
      if (!token) continue;

      try {
        await fetch(BASE + '/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
      } catch {}
    }

    const report = {
      startedAt,
      finishedAt: new Date().toISOString(),
      status: failure ? 'FAIL' : 'PASS',
      environment: {
        composeProject: PROJECT,
        database: DATABASE,
        baseUrl: BASE,
      },
      total: results.length,
      passed: results.filter((r) => r.status === 'PASS').length,
      failed: results.filter((r) => r.status === 'FAIL').length,
      failure,
      results,
      limitations: [
        'Representative Docker integration tests.',
        'Not the complete Postman regression.',
        'Disposable source, viewer and audit records retained.',
        'Additional fixtures may remain after failure.',
        'No credentials or access tokens retained in report.',
      ],
    };

    const directory = path.join(
      __dirname,
      '..',
      '.tmp',
      'validation',
      `docker-integration-${tag}`,
    );

    fs.mkdirSync(directory, { recursive: true });

    const file = path.join(directory, 'summary.json');

    fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n', {
      flag: 'wx',
    });

    console.log('\n========== SUMMARY ==========');
    console.log('Status:', report.status);
    console.log('Total:', report.total);
    console.log('Passed:', report.passed);
    console.log('Failed:', report.failed);
    console.log('Report:', file);
  }
})();
