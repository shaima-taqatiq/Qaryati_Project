import { SourceType } from '../entities/source.entity';

export class SourceResponseDto {
  id: number;
  title: string;
  sourceType: SourceType;
  author: string | null;
  publisher: string | null;
  publicationYear: number | null;
  url: string | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}
