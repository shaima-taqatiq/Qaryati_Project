import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module';
import { UsersService } from '../../src/users/users.service';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { Role } from '../../src/common/auth/role.enum';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../../src/common/middleware/request-id.middleware';

describe('Real authentication service and JWT module HTTP contract (no database)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const password = randomBytes(24).toString('base64url');
  const secret = randomBytes(48).toString('hex');
  const users = {
    findByEmailWithPassword: jest.fn(),
    findById: jest.fn(),
    findAll: jest.fn(),
  };
  beforeAll(async () => {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    users.findByEmailWithPassword.mockResolvedValue({
      id: '42',
      username: 'contract_fixture',
      email: 'contract@example.test',
      role: Role.ADMIN,
      enabled: true,
      passwordHash,
    });
    users.findById.mockResolvedValue({
      id: '42',
      username: 'contract_fixture',
      email: 'contract@example.test',
      role: Role.ADMIN,
      enabled: true,
    });
    users.findAll.mockResolvedValue([]);
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub(users))
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
      })
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      .overrideProvider(UsersService)
      .useValue(users)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    const middleware = new RequestIdMiddleware();
    app.use(middleware.use.bind(middleware));
    await app.init();
    jwt = app.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => jest.clearAllMocks());
  it('keeps login JSON, HS256, 900-second lifetime, Request ID and subsequent Bearer authorization', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Request-Id', 'phase-b-login')
      .send({ email: 'CONTRACT@EXAMPLE.TEST', password })
      .expect(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['x-request-id']).toBe('phase-b-login');
    expect(Object.keys(response.body).sort()).toEqual([
      'access_token',
      'expires_in',
      'token_type',
      'user',
    ]);
    expect(response.body).toMatchObject({
      token_type: 'Bearer',
      expires_in: 900,
      user: {
        id: '42',
        username: 'contract_fixture',
        email: 'contract@example.test',
        role: 'ADMIN',
      },
    });
    expect(Object.keys(response.body.user).sort()).toEqual([
      'email',
      'id',
      'role',
      'username',
    ]);
    expect(users.findByEmailWithPassword).toHaveBeenCalledTimes(1);
    expect(users.findByEmailWithPassword).toHaveBeenCalledWith(
      'contract@example.test',
    );
    const verified = jwt.verify(response.body.access_token, { complete: true });
    expect(verified.header.alg).toBe('HS256');
    expect(verified.payload).toMatchObject({ sub: '42', role: 'ADMIN' });
    expect(verified.payload.exp - verified.payload.iat).toBe(900);
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(response.body.access_token, { type: 'bearer' })
      .expect(200);
    expect(users.findById).toHaveBeenCalledTimes(1);
    expect(users.findById).toHaveBeenCalledWith('42');
  });
  it('keeps the public credential error envelope and does not set authentication cookies', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Request-Id', 'phase-b-invalid')
      .send({
        email: 'contract@example.test',
        password: 'synthetic-wrong-password',
      })
      .expect(401);
    expect(response.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Invalid credentials',
      requestId: 'phase-b-invalid',
      path: '/api/v1/auth/login',
    });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body).not.toHaveProperty('access_token');
    expect(users.findByEmailWithPassword).toHaveBeenCalledTimes(1);
    expect(users.findById).not.toHaveBeenCalled();
  });
});
