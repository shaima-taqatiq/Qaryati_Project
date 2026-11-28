export function migrationsOnStartup(value: string | undefined): boolean {
  if (value === 'true') return true;
  if (value === undefined || value === 'false') return false;
  if (value === 'false') return false;
  throw new Error('DB_RUN_MIGRATIONS must be true or false');
}
