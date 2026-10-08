import {
  Column,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { LocalAuthority } from './local-authority.entity';

@Entity('governorate')
export class Governorate {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'name_ar', type: 'varchar', length: 100, unique: true })
  nameAr: string;

  @Column({ name: 'name_en', type: 'varchar', length: 100, unique: true })
  nameEn: string;

  @OneToMany(
    () => LocalAuthority,
    (localAuthority) => localAuthority.governorate,
  )
  localAuthorities: LocalAuthority[];
}