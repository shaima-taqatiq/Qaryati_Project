import type { FacilityType } from '../entities/facility.entity';

export class FacilityResponseDto {
  id: number;
  villageId: number;
  facilityType: FacilityType;
  name: string;
  description: string | null;
  createdBy: number | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}
