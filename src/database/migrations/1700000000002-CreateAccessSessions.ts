import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateAccessSessions1700000000002 implements MigrationInterface {
  name = 'CreateAccessSessions1700000000002';
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE auth_session (
      id UUID PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES app_user(id),
      transport VARCHAR(7) NOT NULL CHECK (transport IN ('bearer', 'browser')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      CHECK (expires_at > created_at),
      CHECK (revoked_at IS NULL OR revoked_at >= created_at)
    )`);
    await runner.query(
      'CREATE INDEX idx_auth_session_user ON auth_session(user_id)',
    );
    await runner.query(
      'CREATE INDEX idx_auth_session_expiry ON auth_session(expires_at)',
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE auth_session');
  }
}
