import { DataStatus } from '../../common/verification/data-status.enum';

export class PopulationResponseDto {
  id: string;
  villageId: string;
  populationValue: number;
  referenceYear: number;
  referenceDate: string | null;
  sourceId: string;
  note: string | null;
  dataStatus: DataStatus;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  updatedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  reviewReason: string | null;
  version: number;
}
