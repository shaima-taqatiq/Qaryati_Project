import { UnprocessableEntityException } from '@nestjs/common';
import { VillagePolicy } from './village.policy';
import { LocalAuthority } from '../entities/local-authority.entity';

describe('VillagePolicy', () => {
  it('allows a local authority belonging to the selected governorate', () => {
    const authority = { id: 1, governorateId: 5 } as LocalAuthority;

    expect(() =>
      VillagePolicy.assertAuthorityMatchesGovernorate(5, authority),
    ).not.toThrow();
  });

  it('rejects a local authority belonging to another governorate', () => {
    const authority = { id: 1, governorateId: 7 } as LocalAuthority;

    expect(() =>
      VillagePolicy.assertAuthorityMatchesGovernorate(5, authority),
    ).toThrow(UnprocessableEntityException);
  });

  it('allows a village without a local authority', () => {
    expect(() =>
      VillagePolicy.assertAuthorityMatchesGovernorate(5, null),
    ).not.toThrow();
  });
});
