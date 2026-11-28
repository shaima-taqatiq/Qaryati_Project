import { migrationsOnStartup } from './migration-startup';
describe('Explicit migration startup policy', () => {
  it('preserves legacy startup by default', () =>
    expect(migrationsOnStartup(undefined)).toBe(true));
  it('permits the isolated launcher to disable automatic migrations', () =>
    expect(migrationsOnStartup('false')).toBe(false));
  it('keeps explicit true compatible', () =>
    expect(migrationsOnStartup('true')).toBe(true));
  it.each(['', 'FALSE', '0', 'yes'])('rejects ambiguous value %j', (value) =>
    expect(() => migrationsOnStartup(value)).toThrow(),
  );
});
