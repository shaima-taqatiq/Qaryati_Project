import { Village } from '../entities/village.entity';
import { VillageResponseDto } from '../dto/village-response.dto';

export class VillageMapper {
  static toResponse(village: Village): VillageResponseDto {
    return {
      id: Number(village.id),
      slug: village.slug,
      nameAr: village.nameAr,
      nameEn: village.nameEn ?? null,
      governorate: {
        id: Number(village.governorate.id),
        nameAr: village.governorate.nameAr,
        nameEn: village.governorate.nameEn,
      },
      localAuthority: village.localAuthority
        ? {
            id: Number(village.localAuthority.id),
            nameAr: village.localAuthority.nameAr,
            nameEn: village.localAuthority.nameEn ?? null,
          }
        : null,
      createdAt: village.createdAt,
      updatedAt: village.updatedAt,
      version: Number(village.version),
    };
  }
}
