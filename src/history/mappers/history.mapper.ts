import {
  HistoricalEventResponseDto,
  HistoricalOverviewResponseDto,
} from '../dto/history.dto';
import { HistoricalEvent } from '../entities/historical-event.entity';
import { HistoricalOverview } from '../entities/historical-overview.entity';

const id = (value: string | number | null | undefined) =>
  value == null ? null : String(value);

// Plain copy for the audit log (its JSON columns take records, not DTO classes).
export const auditValue = (dto: object): Record<string, unknown> => ({ ...dto });

export class HistoryMapper {
  static toOverviewResponse(
    entity: HistoricalOverview,
  ): HistoricalOverviewResponseDto {
    return {
      villageId: String(entity.villageId),
      overview: entity.overview,
      sourceId: String(entity.sourceId),
      dataStatus: entity.dataStatus,
      createdBy: id(entity.createdBy),
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
      updatedBy: id(entity.updatedBy),
      verifiedBy: id(entity.verifiedBy),
      verifiedAt: entity.verifiedAt ?? null,
      version: Number(entity.version),
    };
  }

  static toEventResponse(entity: HistoricalEvent): HistoricalEventResponseDto {
    return {
      id: String(entity.id),
      villageId: String(entity.villageId),
      yearFrom: entity.yearFrom ?? null,
      yearTo: entity.yearTo ?? null,
      title: entity.title,
      description: entity.description ?? null,
      sourceId: String(entity.sourceId),
      dataStatus: entity.dataStatus,
      createdBy: id(entity.createdBy),
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
      updatedBy: id(entity.updatedBy),
      verifiedBy: id(entity.verifiedBy),
      verifiedAt: entity.verifiedAt ?? null,
      version: Number(entity.version),
    };
  }
}
