import { LocalAuthority } from '../entities/local-authority.entity';
import { LocalAuthorityResponseDto } from '../dto/local-authority-response.dto';

export class LocalAuthorityMapper {
  static toResponse(
    localAuthority: LocalAuthority,
  ): LocalAuthorityResponseDto {
    return {
      id: localAuthority.id,
      governorateId: localAuthority.governorateId,
      nameAr: localAuthority.nameAr,
      nameEn: localAuthority.nameEn,
      authorityType: localAuthority.authorityType,
    };
  }

  static toResponseList(
    localAuthorities: LocalAuthority[],
  ): LocalAuthorityResponseDto[] {
    return localAuthorities.map((localAuthority) =>
      this.toResponse(localAuthority),
    );
  }
}