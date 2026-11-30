import { main } from './bootstrap-admin.cli';
import { DataSource } from 'typeorm';
import { existsSync } from 'node:fs';
import { readInitialAdminInput } from './bootstrap-admin-input';
import { bootstrapInitialAdmin } from './bootstrap-initial-admin';

jest.mock('typeorm', () => {
  const actual = jest.requireActual('typeorm');

  return {
    ...actual,
    DataSource: jest.fn(),
  };
});

jest.mock('node:fs', () => ({
  ...jest.requireActual('node:fs'),
  existsSync: jest.fn(),
}));

jest.mock('./bootstrap-admin-input', () => ({
  readInitialAdminInput: jest.fn(),
}));

jest.mock('./bootstrap-initial-admin', () => ({
  bootstrapInitialAdmin: jest.fn(),
}));

describe('First ADMIN Deployment CLI', () => {
  const originalArgv = process.argv;
  const originalEnv = process.env;

  const stdinTTY = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');

  const stdoutTTY = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');

  const account = {
    username: 'test_admin',
    email: 'admin@example.test',
    password: 'Synthetic-Test-Password-123!',
  };

  const db = {
    initialize: jest.fn(),
    query: jest.fn(),
    destroy: jest.fn(),
    isInitialized: true,
  };

  function setTTY(value: boolean) {
    Object.defineProperty(process.stdin, 'isTTY', {
      configurable: true,
      value,
    });

    Object.defineProperty(process.stdout, 'isTTY', {
      configurable: true,
      value,
    });
  }

  beforeEach(() => {
    jest.resetAllMocks();

    process.argv = ['node', 'bootstrap-admin.cli.js', '--approve-first-admin'];

    process.env = {
      ...originalEnv,
      DB_HOST: '127.0.0.1',
      DB_PORT: '5432',
      DB_USERNAME: 'test_owner',
      DB_PASSWORD: 'synthetic-db-password',
      DB_DATABASE: 'isolated_test',
    };

    setTTY(true);

    db.isInitialized = true;

    db.initialize.mockResolvedValue(db);

    db.query.mockResolvedValue([
      {
        database: 'isolated_test',
        username: 'test_owner',
      },
    ]);

    db.destroy.mockResolvedValue(undefined);

    jest.mocked(existsSync).mockReturnValue(false);

    jest
      .mocked(DataSource)
      .mockImplementation(() => db as unknown as DataSource);

    jest.mocked(readInitialAdminInput).mockResolvedValue(account);

    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.env = originalEnv;

    if (stdinTTY) {
      Object.defineProperty(process.stdin, 'isTTY', stdinTTY);
    } else {
      Reflect.deleteProperty(process.stdin, 'isTTY');
    }

    if (stdoutTTY) {
      Object.defineProperty(process.stdout, 'isTTY', stdoutTTY);
    } else {
      Reflect.deleteProperty(process.stdout, 'isTTY');
    }

    jest.restoreAllMocks();
  });

  it('rejects execution without explicit approval', async () => {
    process.argv = ['node', 'bootstrap-admin.cli.js'];

    await expect(main()).rejects.toThrow('Explicit approval required');

    expect(DataSource).not.toHaveBeenCalled();
  });

  it('rejects unexpected arguments', async () => {
    process.argv.push('--unexpected');

    await expect(main()).rejects.toThrow('Explicit approval required');

    expect(DataSource).not.toHaveBeenCalled();
  });

  it('rejects non-interactive execution', async () => {
    setTTY(false);

    await expect(main()).rejects.toThrow('Interactive terminal required');

    expect(DataSource).not.toHaveBeenCalled();
  });

  it.each(['DB_HOST', 'DB_PORT', 'DB_USERNAME', 'DB_PASSWORD', 'DB_DATABASE'])(
    'rejects missing %s',
    async (key) => {
      delete process.env[key];

      await expect(main()).rejects.toThrow(`Missing configuration: ${key}`);

      expect(DataSource).not.toHaveBeenCalled();
    },
  );

  it.each(['0', '-1', '65536', 'abc', '12.5'])(
    'rejects invalid database port %s',
    async (port) => {
      process.env.DB_PORT = port;

      await expect(main()).rejects.toThrow('Invalid database port');

      expect(DataSource).not.toHaveBeenCalled();
    },
  );

  it('rejects a mismatched database identity', async () => {
    db.query.mockResolvedValue([
      {
        database: 'unexpected_database',
        username: 'test_owner',
      },
    ]);

    await expect(main()).rejects.toThrow('Database identity mismatch');

    expect(readInitialAdminInput).not.toHaveBeenCalled();

    expect(bootstrapInitialAdmin).not.toHaveBeenCalled();

    expect(db.destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects a mismatched database username', async () => {
    db.query.mockResolvedValue([
      {
        database: 'isolated_test',
        username: 'unexpected_user',
      },
    ]);

    await expect(main()).rejects.toThrow('Database identity mismatch');

    expect(bootstrapInitialAdmin).not.toHaveBeenCalled();

    expect(db.destroy).toHaveBeenCalledTimes(1);
  });

  it('uses safe database connection options', async () => {
    await main();

    expect(DataSource).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'postgres',
        host: '127.0.0.1',
        synchronize: false,
        migrationsRun: false,
        logging: false,
      }),
    );
  });

  it('creates the first ADMIN after confirmation', async () => {
    await main();

    expect(readInitialAdminInput).toHaveBeenCalledTimes(1);

    expect(bootstrapInitialAdmin).toHaveBeenCalledWith(db, account);

    expect(db.destroy).toHaveBeenCalledTimes(1);
  });

  it('does not log database or account passwords', async () => {
    await main();

    const output = JSON.stringify(jest.mocked(console.log).mock.calls);

    expect(output).not.toContain(account.password);

    expect(output).not.toContain(process.env.DB_PASSWORD);
  });

  it('closes the connection when input is cancelled', async () => {
    jest
      .mocked(readInitialAdminInput)
      .mockRejectedValue(new Error('Cancelled'));

    await expect(main()).rejects.toThrow('Cancelled');

    expect(bootstrapInitialAdmin).not.toHaveBeenCalled();

    expect(db.destroy).toHaveBeenCalledTimes(1);
  });

  it('closes the connection when bootstrap fails', async () => {
    jest
      .mocked(bootstrapInitialAdmin)
      .mockRejectedValue(new Error('ADMIN exists'));

    await expect(main()).rejects.toThrow('ADMIN exists');

    expect(db.destroy).toHaveBeenCalledTimes(1);
  });

  it('does not destroy an uninitialized connection', async () => {
    db.isInitialized = false;

    db.initialize.mockRejectedValue(new Error('Connection failed'));

    await expect(main()).rejects.toThrow('Connection failed');

    expect(db.destroy).not.toHaveBeenCalled();

    expect(bootstrapInitialAdmin).not.toHaveBeenCalled();
  });
});
