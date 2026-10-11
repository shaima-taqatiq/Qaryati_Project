import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { DataStatus } from '../../../common/verification/data-status.enum';

@Entity('name_origin')
export class NameOrigin {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'village_id', type: 'bigint' })
  villageId: string;

  @Column({ type: 'text' })
  meaning: string;

  @Column({ type: 'text', nullable: true })
  explanation: string | null;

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
