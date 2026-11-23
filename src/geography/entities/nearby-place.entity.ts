import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { numericTransformer } from '../../common/utils/numeric.transformer';

export enum NearbyPlaceType {
  VILLAGE = 'VILLAGE',
  CITY = 'CITY',
}

// Stored as free text in the database; the API accepts only these codes.
export enum CompassDirection {
  N = 'N',
  NE = 'NE',
  E = 'E',
  SE = 'SE',
  S = 'S',
  SW = 'SW',
  W = 'W',
  NW = 'NW',
}

@Entity('nearby_place')
export class NearbyPlace {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'village_id', type: 'bigint' })
  villageId: string;

  @Column({ name: 'nearby_village_id', type: 'bigint', nullable: true })
  nearbyVillageId: string | null;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ name: 'place_type', type: 'varchar', length: 20 })
  placeType: NearbyPlaceType;

  @Column({
    name: 'distance_km',
    type: 'numeric',
    precision: 7,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  distanceKm: number | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  direction: CompassDirection | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @VersionColumn({ type: 'bigint' })
  version: number;
}
