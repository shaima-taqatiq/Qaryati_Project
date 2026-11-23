import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditRequestIdIndex1700000000003 implements MigrationInterface {
  name = 'AddAuditRequestIdIndex1700000000003';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      'CREATE INDEX idx_audit_request_id ON audit_log(request_id)',
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX idx_audit_request_id');
  }
}
