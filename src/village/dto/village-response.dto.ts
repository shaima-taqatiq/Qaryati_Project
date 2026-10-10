export class VillageResponseDto {
  id: number;
  slug: string;
  nameAr: string;
  nameEn: string | null;
  governorate: {
    id: number;
    nameAr: string;
    nameEn: string;
  };
  localAuthority: {
    id: number;
    nameAr: string;
    nameEn: string | null;
  } | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}
