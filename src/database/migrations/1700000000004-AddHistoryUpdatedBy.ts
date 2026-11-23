import { MigrationInterface, QueryRunner } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';

export class AddHistoryUpdatedBy1700000000004 implements MigrationInterface {
  name = 'AddHistoryUpdatedBy1700000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const sql = readFileSync(
      join(__dirname, 'sql', 'V5__history_updated_by.sql'),
      'utf8',
    );

    await queryRunner.query(sql);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE historical_event DROP COLUMN IF EXISTS updated_by;
      ALTER TABLE historical_overview DROP COLUMN IF EXISTS updated_by;
    `);
  }
}
