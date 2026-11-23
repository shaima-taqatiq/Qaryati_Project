const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { Client } = require('pg');
const argon2 = require('argon2');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const { HttpExceptionFilter } = require('../../src/common/filters/http-exception.filter');

async function withLandmarkDatabase(run) {
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const setting = key => compose.match(new RegExp('^\\s*' + key + ':\\s*(\\S+)', 'm'))[1];
  const connection = {
    host: '127.0.0.1', port: 5433, connectionTimeoutMillis: 4000,
    user: setting('POSTGRES_USER'), password: setting('POSTGRES_PASSWORD'),
  };
  const database = 'p4_landmark_test_' + randomBytes(12).toString('hex');
  const admin = new Client({ ...connection, database: 'postgres' });
  await admin.connect();
  let ownsDatabase = false;
  let app;
  let fixture;
  try {
    await admin.query('CREATE DATABASE ' + database);
    ownsDatabase = true;
    Object.assign(process.env, {
      DB_HOST: connection.host, DB_PORT: String(connection.port), DB_USERNAME: connection.user,
      DB_PASSWORD: connection.password, DB_DATABASE: database, JWT_SECRET: randomBytes(32).toString('hex'),
    });
    const { AppModule } = require('../../src/app.module');
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    fixture = new Client({ ...connection, database });
    await fixture.connect();
    const sql = (query, params) => fixture.query(query, params);
    async function http(method, path, token, body, requestId) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      if (requestId) headers['X-Request-Id'] = requestId;
      const response = await fetch(base + path, {
        method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : text, location: response.headers.get('Location') };
    }

    const password = randomBytes(32).toString('hex');
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    const accounts = {};
    for (const role of ['EDITOR', 'ADMIN', 'VIEWER', 'VERIFIER']) {
      const email = role.toLowerCase() + '@example.test';
      const result = await sql('INSERT INTO app_user(username,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id',
        [role, email, hash, role]);
      const login = await http('POST', '/api/v1/auth/login', null, { email, password });
      assert.equal(login.status, 200);
      accounts[role] = { id: Number(result.rows[0].id), token: login.body.access_token };
    }
    const village = (await sql("INSERT INTO village(slug,name_ar,governorate_id) SELECT 'fixture','fixture',min(id) FROM governorate RETURNING id")).rows[0].id;
    const sourceIds = (await sql("INSERT INTO source(title,source_type) VALUES ('Original','BOOK'),('Replacement','OTHER') RETURNING id")).rows.map(r => Number(r.id));
    const list = '/api/v1/villages/' + village + '/landmarks';
    const initial = { name: 'Spring', landmarkType: 'SPRING', sourceId: sourceIds[0], latitude: 0, longitude: 35.123456, description: 'Fixture' };
    await run({ sql, http, accounts, list, initial, sourceIds });
  } finally {
    try {
      if (app) await app.close();
      if (fixture) await fixture.end();
    } finally {
      try { if (ownsDatabase) await admin.query('DROP DATABASE ' + database); }
      finally { await admin.end(); }
    }
  }
}

module.exports = { withLandmarkDatabase };
