import { GovernorateMapper } from './governorate.mapper';
import { Governorate } from '../entities/governorate.entity';

describe('GovernorateMapper', () => {
  it('should map a governorate entity to a response DTO', () => {
    const governorate = {
      id: 4,
      nameAr: 'نابلس',
      nameEn: 'Nablus',
    } as Governorate;

    const result = GovernorateMapper.toResponse(governorate);

    expect(result).toEqual({
      id: 4,
      nameAr: 'نابلس',
      nameEn: 'Nablus',
    });
  });

  it('should map a list of governorates', () => {
    const governorates = [
      {
        id: 4,
        nameAr: 'نابلس',
        nameEn: 'Nablus',
      },
      {
        id: 1,
        nameAr: 'جنين',
        nameEn: 'Jenin',
      },
    ] as Governorate[];

    const result =
      GovernorateMapper.toResponseList(governorates);

    expect(result).toHaveLength(2);
    expect(result[0].nameEn).toBe('Nablus');
    expect(result[1].nameEn).toBe('Jenin');
  });
});