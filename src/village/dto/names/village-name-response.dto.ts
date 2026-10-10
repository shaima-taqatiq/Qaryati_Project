import { DataStatus } from '../../../common/verification/data-status.enum';
import { NameType } from '../../entities/names/name-type.enum';

export class VillageNameResponseDto {
  id: string;
  villageId: string;
  name: string;
  language: string;
  nameType: NameType;
  periodFrom: number | null;
  periodTo: number | null;
  sourceId: string;
  dataStatus: DataStatus;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  version: number;
}
