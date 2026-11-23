import type { EconomicActivityCategory } from '../entities/economic-activity.entity';

export class EconomicActivityResponseDto {
  id: number;
  villageId: number;
  category: EconomicActivityCategory;
  name: string;
  description: string | null;
  createdBy: number | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}
