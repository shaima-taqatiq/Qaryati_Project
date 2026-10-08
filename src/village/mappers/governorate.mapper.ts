import { Governorate } from '../entities/governorate.entity';
import { GovernorateResponseDto } from '../dto/governorate-response.dto';

export class GovernorateMapper {
  static toResponse(
    governorate: Governorate,
  ): GovernorateResponseDto {
    return {
      id: governorate.id,
      nameAr: governorate.nameAr,
      nameEn: governorate.nameEn,
    };
  }

  static toResponseList(
    governorates: Governorate[],
  ): GovernorateResponseDto[] {
    return governorates.map((governorate) =>
      this.toResponse(governorate),
    );
  }
}