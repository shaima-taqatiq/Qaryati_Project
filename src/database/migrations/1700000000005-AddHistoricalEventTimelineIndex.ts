import { MigrationInterface, QueryRunner } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';

export class AddHistoricalEventTimelineIndex1700000000005
  implements MigrationInterface
{
  name = 'AddHistoricalEventTimelineIndex1700000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const sql = readFileSync(
      join(__dirname, 'sql', 'V6__historical_event_timeline_index.sql'),
      'utf8',
    );

    await queryRunner.query(sql);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX idx_historical_event_village ON historical_event (village_id);
      DROP INDEX IF EXISTS ix_historical_event_timeline;
    `);
  }
}
