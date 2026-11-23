import {
  Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';
import { AppUser } from '../../users/entities/app-user.entity';
import { Village } from '../../village/entities/village.entity';

export enum EconomicActivityCategory {
  CROP = 'CROP',
  CRAFT = 'CRAFT',
  INDUSTRY = 'INDUSTRY',
  OTHER = 'OTHER',
}

@Entity('economic_activity')
@Index('idx_economic_activity_village', ['villageId'])
@Check('economic_activity_category_check', "category IN ('CROP','CRAFT','INDUSTRY','OTHER')")
export class EconomicActivity {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' })
  id: number;

  @Column({ name: 'village_id', type: 'bigint' })
  villageId: number;

  @ManyToOne(() => Village, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'village_id' })
  village: Village;

  @Column({ type: 'varchar', length: 20 })
  category: EconomicActivityCategory;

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
