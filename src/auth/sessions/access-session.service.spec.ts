import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AccessSessionService } from './access-session.service';

describe('AccessSessionService fail-closed boundaries', () => {
  const query = jest.fn();
  const transaction = jest.fn();
  const service = new AccessSessionService({
    query,
    transaction,
  } as unknown as DataSource);
  beforeEach(() => jest.resetAllMocks());
  it.each(['0', '01', '-1', '9223372036854775808', '9007199254740993x'])(
    'rejects invalid identity %s before SQL',
    async (id) => {
      await expect(
        service.assertActive(randomUUID(), id, 'bearer', 1),
      ).rejects.toMatchObject({ status: 401 });
      expect(query).not.toHaveBeenCalled();
    },
  );
  it('rejects missing session without accepting stateless fallback', async () => {
    query.mockResolvedValue([]);
    await expect(
      service.assertActive(randomUUID(), '9007199254740993', 'bearer', 123),
    ).rejects.toMatchObject({ status: 401 });
    expect(query.mock.calls[0][1][1]).toBe('9007199254740993');
  });
  it('propagates store outages rather than authenticating', async () => {
    const failure = new Error('synthetic store unavailable');
    query.mockRejectedValue(failure);
    await expect(
      service.assertActive(randomUUID(), '1', 'bearer', 123),
    ).rejects.toBe(failure);
  });
  it('rejects malformed session identifiers before SQL', async () => {
    await expect(
      service.assertActive('not-a-session', '1', 'bearer', 123),
    ).rejects.toMatchObject({ status: 401 });
    expect(query).not.toHaveBeenCalled();
  });
});
