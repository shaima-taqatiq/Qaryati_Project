import { MigrationInterface, QueryRunner } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';

export class AddGeographyIndexesAndVersion1700000000003
  implements MigrationInterface
{
  name = 'AddGeographyIndexesAndVersion1700000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const sql = readFileSync(
      join(__dirname, 'sql', 'V4__geography_indexes_and_version.sql'),
      'utf8',
    );

    await queryRunner.query(sql);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS ux_nearby_place_village_name_type;
      DROP INDEX IF EXISTS ux_nearby_place_village_nearby;
      ALTER TABLE nearby_place
        DROP COLUMN IF EXISTS updated_at,
        DROP COLUMN IF EXISTS version;
    `);
  }
}
