import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Governorate } from './governorate.entity';
import { LocalAuthority } from './local-authority.entity';

@Entity('village')
export class Village {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 120, unique: true })
  slug: string;

  @Column({ name: 'name_ar', type: 'varchar', length: 150 })
  nameAr: string;

  @Column({ name: 'name_en', type: 'varchar', length: 150, nullable: true })
  nameEn: string | null;

  @Column({ name: 'governorate_id', type: 'bigint' })
  governorateId: number;

  @ManyToOne(() => Governorate, { nullable: false })
  @JoinColumn({ name: 'governorate_id' })
  governorate: Governorate;

  @Column({ name: 'local_authority_id', type: 'bigint', nullable: true })
  localAuthorityId: number | null;

  @ManyToOne(() => LocalAuthority, { nullable: true })
  @JoinColumn({ name: 'local_authority_id' })
  localAuthority: LocalAuthority | null;

  @Column({ name: 'created_by', type: 'bigint', nullable: true })
  createdBy: number | null;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;

  @Column({ type: 'bigint', default: 0 })
  version: number;
}
