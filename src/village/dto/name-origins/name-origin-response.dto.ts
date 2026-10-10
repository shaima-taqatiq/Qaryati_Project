import { DataStatus } from '../../../common/verification/data-status.enum';

export class NameOriginResponseDto {
  id: string;
  villageId: string;
  meaning: string;
  explanation: string | null;
  sourceId: string;
  dataStatus: DataStatus;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  version: number;
}
