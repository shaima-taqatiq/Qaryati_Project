import {
  Column,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { numericTransformer } from '../../common/utils/numeric.transformer';

@Entity('village_location')
export class VillageLocation {
  @PrimaryColumn({ name: 'village_id', type: 'bigint' })
  villageId: string;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: numericTransformer,
  })
  latitude: number | null;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: numericTransformer,
  })
  longitude: number | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({
    name: 'elevation_m',
    type: 'numeric',
    precision: 7,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  elevationM: number | null;

  @Column({
    name: 'area_km2',
    type: 'numeric',
    precision: 10,
    scale: 3,
    nullable: true,
    transformer: numericTransformer,
  })
  areaKm2: number | null;

  // Reserved for the geocoding integration; never set through this API.
  @Column({
    name: 'geocode_provider',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  geocodeProvider: string | null;

  @Column({ name: 'geocoded_at', type: 'timestamptz', nullable: true })
  geocodedAt: Date | null;

  @Column({ name: 'updated_by', type: 'bigint', nullable: true })
  updatedBy: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @VersionColumn({ type: 'bigint' })
  version: number;
}
