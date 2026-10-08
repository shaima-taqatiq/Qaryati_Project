import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { Governorate } from './governorate.entity';

@Entity('local_authority')
export class LocalAuthority {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'governorate_id', type: 'bigint' })
  governorateId: number;

  @Column({ name: 'name_ar', type: 'varchar', length: 150 })
  nameAr: string;

  @Column({ name: 'name_en', type: 'varchar', length: 150, nullable: true })
  nameEn: string | null;

  @Column({ name: 'authority_type', type: 'varchar', length: 30 })
  authorityType: string;

  @ManyToOne(
    () => Governorate,
    (governorate) => governorate.localAuthorities,
    { nullable: false },
  )
  @JoinColumn({ name: 'governorate_id' })
  governorate: Governorate;
}