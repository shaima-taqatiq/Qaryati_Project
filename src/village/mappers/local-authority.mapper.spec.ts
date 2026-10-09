import { LocalAuthorityMapper } from './local-authority.mapper';
import { LocalAuthority } from '../entities/local-authority.entity';

describe('LocalAuthorityMapper', () => {
  it('should map a local authority entity to a response DTO', () => {
    const localAuthority = {
      id: 1,
      governorateId: 4,
      nameAr: 'بلدية اختبار',
      nameEn: 'Test Municipality',
      authorityType: 'MUNICIPALITY',
    } as LocalAuthority;

    const result =
      LocalAuthorityMapper.toResponse(localAuthority);

    expect(result).toEqual({
      id: 1,
      governorateId: 4,
      nameAr: 'بلدية اختبار',
      nameEn: 'Test Municipality',
      authorityType: 'MUNICIPALITY',
    });
  });

  it('should map a list of local authorities', () => {
    const localAuthorities = [
      {
        id: 1,
        governorateId: 4,
        nameAr: 'بلدية اختبار',
        nameEn: 'Test Municipality',
        authorityType: 'MUNICIPALITY',
      },
      {
        id: 2,
        governorateId: 1,
        nameAr: 'مجلس اختبار',
        nameEn: 'Test Council',
        authorityType: 'VILLAGE_COUNCIL',
      },
    ] as LocalAuthority[];

    const result =
      LocalAuthorityMapper.toResponseList(localAuthorities);

    expect(result).toHaveLength(2);
    expect(result[0].nameEn).toBe('Test Municipality');
    expect(result[1].nameEn).toBe('Test Council');
  });
});