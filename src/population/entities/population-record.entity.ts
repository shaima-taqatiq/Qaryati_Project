import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { DataStatus } from '../../common/verification/data-status.enum';

@Entity('population_record')
export class PopulationRecord {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'village_id', type: 'bigint' })
  villageId: string;

  @Column({ name: 'population_value', type: 'integer' })
  populationValue: number;

  @Column({ name: 'reference_year', type: 'integer' })
  referenceYear: number;

  @Column({ name: 'reference_date', type: 'date', nullable: true })
  referenceDate: string | null;

  @Column({ name: 'source_id', type: 'bigint' })
  sourceId: string;

  @Column({ type: 'text', nullable: true })
  note: string | null;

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

  // Last substantive editor of the content. Reviews, reopening and automated
  // status recalculation do not change it (unlike updatedAt, which tracks any write).
  @Column({ name: 'updated_by', type: 'bigint', nullable: true })
  updatedBy: string | null;

  // The last completed VERIFIED or REJECTED review. After a reopen this still
  // describes that earlier review, not a currently active approval; only
  // verifiedBy/verifiedAt say whether an approval is currently active.
  @Column({ name: 'reviewed_by', type: 'bigint', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'review_reason', type: 'text', nullable: true })
  reviewReason: string | null;

  @VersionColumn({ type: 'bigint' })
  version: number;
}
