import { MigrationInterface, QueryRunner } from 'typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';

export class CreateTables1700000000000 implements MigrationInterface {
  name = 'CreateTables1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const sql = readFileSync(
      join(__dirname, 'sql', 'V1__create_tables.sql'),
      'utf8',
    );

    await queryRunner.query(sql);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS audit_log;
      DROP TABLE IF EXISTS facility;
      DROP TABLE IF EXISTS economic_activity;
      DROP TABLE IF EXISTS cultural_element;
      DROP TABLE IF EXISTS landmark;
      DROP TABLE IF EXISTS historical_event;
      DROP TABLE IF EXISTS historical_overview;
      DROP TABLE IF EXISTS population_record;
      DROP TABLE IF EXISTS nearby_place;
      DROP TABLE IF EXISTS village_location;
      DROP TABLE IF EXISTS name_origin;
      DROP TABLE IF EXISTS village_name;
      DROP TABLE IF EXISTS village;
      DROP TABLE IF EXISTS source;
      DROP TABLE IF EXISTS app_user;
      DROP TABLE IF EXISTS local_authority;
      DROP TABLE IF EXISTS governorate;
    `);
  }
}