import { UnprocessableEntityException } from '@nestjs/common';
import { LocalAuthority } from '../entities/local-authority.entity';

export class VillagePolicy {
  static assertAuthorityMatchesGovernorate(
    governorateId: number,
    authority: LocalAuthority | null | undefined,
  ): void {
    if (authority && Number(authority.governorateId) !== Number(governorateId)) {
      throw new UnprocessableEntityException({
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'Local authority must belong to the selected governorate',
      });
    }
  }
}
