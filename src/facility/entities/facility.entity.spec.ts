import { DataSource } from 'typeorm';
import { AppUser } from '../../users/entities/app-user.entity';
import { Governorate } from '../../village/entities/governorate.entity';
import { LocalAuthority } from '../../village/entities/local-authority.entity';
import { Village } from '../../village/entities/village.entity';
import { Facility } from './facility.entity';

it('builds PostgreSQL metadata for V1 without opening a database connection', async () => {
  class OfflineDataSource extends DataSource {
    inspect() { return this.buildMetadatas(); }
  }
  const source = new OfflineDataSource({
    type: 'postgres', entities: [Facility, Village, Governorate, LocalAuthority, AppUser],
  });
  await source.inspect();
  const table = source.getMetadata(Facility);
  expect(table.tableName).toBe('facility');
  expect(table.columns).toHaveLength(9);
  expect(table.findColumnWithPropertyName('version')).toMatchObject({ type: 'bigint', default: 0 });
  expect(table.findColumnWithPropertyName('facilityType')).toMatchObject({ databaseName: 'facility_type', type: 'varchar', length: '30', isNullable: false });
  expect(table.indices.map(index => index.name)).toContain('idx_facility_village');
  expect(table.checks.map(check => check.name)).toContain('facility_facility_type_check');
  expect(table.primaryColumns[0]).toMatchObject({ type: 'bigint', generationStrategy: 'identity' });
  expect(table.foreignKeys).toEqual(expect.arrayContaining([
    expect.objectContaining({ columnNames: ['village_id'], referencedTablePath: 'village', onDelete: 'CASCADE' }),
    expect.objectContaining({ columnNames: ['created_by'], referencedTablePath: 'app_user' }),
  ]));
});
