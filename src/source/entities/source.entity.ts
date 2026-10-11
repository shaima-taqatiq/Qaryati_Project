import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

export enum SourceType {
  BOOK = 'BOOK',
  CENSUS = 'CENSUS',
  ARTICLE = 'ARTICLE',
  WEBSITE = 'WEBSITE',
  ORAL = 'ORAL',
  OTHER = 'OTHER',
}

@Entity('source')
export class Source {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ type: 'varchar', length: 300 })
  title: string;

  @Column({ name: 'source_type', type: 'varchar', length: 20 })
  sourceType: SourceType;

  @Column({ type: 'varchar', length: 200, nullable: true })
  author: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  publisher: string | null;

  @Column({ name: 'publication_year', type: 'integer', nullable: true })
  publicationYear: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  url: string | null;

  @Column({ name: 'created_by', type: 'bigint', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @VersionColumn({ type: 'bigint' })
  version: number;
}
