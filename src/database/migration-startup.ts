export function migrationsOnStartup(value: string | undefined): boolean {
  if (value === undefined || value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('DB_RUN_MIGRATIONS must be true or false');
}
