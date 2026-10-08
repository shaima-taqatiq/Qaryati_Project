import { MigrationInterface, QueryRunner } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';

export class SeedGovernorates1700000000001
  implements MigrationInterface
{
  name = 'SeedGovernorates1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const sql = readFileSync(
      join(__dirname, 'sql', 'V2__seed_governorates.sql'),
      'utf8',
    );

    await queryRunner.query(sql);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM governorate
      WHERE name_en IN (
        'Jenin',
        'Tubas',
        'Tulkarm',
        'Nablus',
        'Qalqilya',
        'Salfit',
        'Ramallah and Al-Bireh',
        'Jericho',
        'Jerusalem',
        'Bethlehem',
        'Hebron',
        'North Gaza',
        'Gaza',
        'Deir al-Balah',
        'Khan Yunis',
        'Rafah'
      );
    `);
  }
}