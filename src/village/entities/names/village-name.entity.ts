import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { NameType } from './name-type.enum';
import { DataStatus } from '../../../common/verification/data-status.enum';

@Entity('village_name')
export class VillageName {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'village_id', type: 'bigint' })
  villageId: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 10, default: 'ar' })
  language: string;

  @Column({ name: 'name_type', type: 'varchar', length: 20 })
  nameType: NameType;

  @Column({ name: 'period_from', type: 'integer', nullable: true })
  periodFrom: number | null;

  @Column({ name: 'period_to', type: 'integer', nullable: true })
  periodTo: number | null;

  @Column({ name: 'source_id', type: 'bigint' })
  sourceId: string;

  @Column({
    name: 'data_status',
    type: 'varchar',
    length: 20,
    default: DataStatus.PENDING,
  })
  dataStatus: DataStatus;

  @Column({ name: 'created_by', type: 'bigint', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'verified_by', type: 'bigint', nullable: true })
  verifiedBy: string | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  @VersionColumn({ type: 'bigint' })
  version: number;
}
