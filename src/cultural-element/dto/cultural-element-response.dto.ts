import { DataStatus } from '../../common/verification/data-status.enum';
import { CulturalElementCategory } from '../entities/cultural-element-category.enum';

export class CulturalElementResponseDto {
  id: number;
  villageId: number;
  category: CulturalElementCategory;
  name: string;
  description: string | null;
  sourceId: number;
  dataStatus: DataStatus;
  createdBy: number | null;
  createdAt: Date;
  updatedAt: Date;
  verifiedBy: number | null;
  verifiedAt: Date | null;
  version: number;
}
