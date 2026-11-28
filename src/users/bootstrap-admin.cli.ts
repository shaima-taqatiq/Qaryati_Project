import 'reflect-metadata';
import { loadEnvFile } from 'node:process';
import { existsSync } from 'node:fs';
import { readInitialAdminInput } from './bootstrap-admin-input';
import { DataSource } from 'typeorm';
import { AppUser } from './entities/app-user.entity';
import { AuditLog } from '../audit/entities/audit-log.entity';
import { bootstrapInitialAdmin } from './bootstrap-initial-admin';

export async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length !== 1 || args[0] !== '--approve-first-admin') {
    throw new Error('Explicit approval required');
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Interactive terminal required');
  }

  if (existsSync('.env')) {
    loadEnvFile('.env');
  }

  const required = (key: string): string => {
    const value = process.env[key];

    if (!value || !value.trim()) {
      throw new Error(`Missing configuration: ${key}`);
    }

    return value;
  };

  const host = required('DB_HOST');
  const port = Number(required('DB_PORT'));
  const username = required('DB_USERNAME');
  const password = required('DB_PASSWORD');
  const database = required('DB_DATABASE');

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid database port');
  }

  const db = new DataSource({
    type: 'postgres',
    host,
    port,
    username,
    password,
    database,
    entities: [AppUser, AuditLog],
    synchronize: false,
    migrationsRun: false,
    logging: false,
  });

  try {
    await db.initialize();

    const [identity] = await db.query(
      'SELECT current_database() AS database, current_user AS username',
    );

    if (identity?.database !== database || identity?.username !== username) {
      throw new Error('Database identity mismatch');
    }

    console.log(
      'Target: ' + JSON.stringify({ host, port, database, username }),
    );

    const input = await readInitialAdminInput(
      'Type CREATE FIRST ADMIN to continue: ',
    );

    await bootstrapInitialAdmin(db, input);

    console.log('Initial ADMIN created successfully.');
  } finally {
    if (db.isInitialized) {
      await db.destroy();
    }
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error(
      'Bootstrap stopped. Check approval, database configuration, migrations, account input and existing ADMIN status. No raw errors or credentials are logged.',
    );

    process.exitCode = 1;
  });
}
