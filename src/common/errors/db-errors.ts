type DriverError = { code?: string; constraint?: string };

// A unique violation (pg 23505) as surfaced by the QueryFailedError of TypeORM.
export function uniqueViolation(
  error: unknown,
): { constraint?: string } | null {
  const driverError = (error as { driverError?: DriverError } | null)
    ?.driverError;

  return driverError?.code === '23505'
    ? { constraint: driverError.constraint }
    : null;
}
