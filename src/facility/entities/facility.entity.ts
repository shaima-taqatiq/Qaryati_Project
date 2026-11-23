import {
  Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';
import { AppUser } from '../../users/entities/app-user.entity';
import { Village } from '../../village/entities/village.entity';

export enum FacilityType {
  SCHOOL = 'SCHOOL',
  CLINIC = 'CLINIC',
  LIBRARY = 'LIBRARY',
  COMMUNITY_CENTER = 'COMMUNITY_CENTER',
  PARK = 'PARK',
  SPORTS = 'SPORTS',
  OTHER = 'OTHER',
}

@Entity('facility')
@Index('idx_facility_village', ['villageId'])
@Check('facility_facility_type_check', "facility_type IN ('SCHOOL','CLINIC','LIBRARY','COMMUNITY_CENTER','PARK','SPORTS','OTHER')")
export class Facility {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' })
  id: number;

  @Column({ name: 'village_id', type: 'bigint' })
  villageId: number;

  @ManyToOne(() => Village, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'village_id' })
  village: Village;

  @Column({ name: 'facility_type', type: 'varchar', length: 30 })
  facilityType: FacilityType;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'created_by', type: 'bigint', nullable: true })
  createdBy: number | null;

  @ManyToOne(() => AppUser, { nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: AppUser | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;

  @Column({ type: 'bigint', default: 0 })
  version: number;
}
