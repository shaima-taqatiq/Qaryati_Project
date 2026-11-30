import { UnprocessableEntityException } from '@nestjs/common';
import { LocalAuthority } from '../entities/local-authority.entity';
import type { Governorate } from '../entities/governorate.entity';

export class VillagePolicy {
  static assertGovernorateExists(governorate: Governorate | null): void {
    if (!governorate) {
      throw new UnprocessableEntityException({
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'governorateId does not reference an existing governorate',
        fieldErrors: [
          { field: 'governorateId', message: 'Governorate does not exist' },
        ],
      });
    }
  }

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
