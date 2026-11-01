import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

import { DataStatus } from '../../common/verification/data-status.enum';

// One overview per village (village_id is the primary key).
@Entity('historical_overview')
export class HistoricalOverview {
  @PrimaryColumn({ name: 'village_id', type: 'bigint' })
  villageId: string;

  @Column({ type: 'text' })
  overview: string;

  @Column({ name: 'source_id', type: 'bigint' })
  sourceId: string;

  @Column({ name: 'data_status', type: 'varchar', length: 20 })
  dataStatus: DataStatus;

  @Column({ name: 'created_by', type: 'bigint', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  // Latest substantive editor (V5); not set by creation or review.
  @Column({ name: 'updated_by', type: 'bigint', nullable: true })
  updatedBy: string | null;

  @Column({ name: 'verified_by', type: 'bigint', nullable: true })
  verifiedBy: string | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  @VersionColumn({ type: 'bigint' })
  version: number;
}
