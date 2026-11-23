import { DataStatus } from '../../common/verification/data-status.enum';
import { LandmarkType } from '../entities/landmark-type.enum';

export class LandmarkResponseDto {
  id: number;
  villageId: number;
  name: string;
  landmarkType: LandmarkType;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  sourceId: number;
  dataStatus: DataStatus;
  createdBy: number | null;
  createdAt: Date;
  updatedAt: Date;
  verifiedBy: number | null;
  verifiedAt: Date | null;
  version: number;
}
