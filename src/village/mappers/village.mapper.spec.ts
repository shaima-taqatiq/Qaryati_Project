import { Village } from '../entities/village.entity';
import { VillageMapper } from './village.mapper';

describe('VillageMapper', () => {
  it('maps a village with its governorate and local authority', () => {
    const village = {
      id: '12',
      slug: 'beit-wazan',
      nameAr: 'بيت وزن',
      nameEn: 'Beit Wazan',
      governorate: {
        id: '3',
        nameAr: 'نابلس',
        nameEn: 'Nablus',
      },
      localAuthority: {
        id: '8',
        nameAr: 'مجلس محلي',
        nameEn: 'Local Council',
      },
      createdAt: new Date('2026-01-01T10:00:00Z'),
      updatedAt: new Date('2026-01-02T10:00:00Z'),
      version: '2',
    } as unknown as Village;

    const result = VillageMapper.toResponse(village);

    expect(result.id).toBe(12);
    expect(result.slug).toBe('beit-wazan');
    expect(result.governorate.id).toBe(3);
    expect(result.localAuthority?.id).toBe(8);
    expect(result.version).toBe(2);
  });

  it('returns null when the village has no local authority', () => {
    const village = {
      id: '12',
      slug: 'beit-wazan',
      nameAr: 'بيت وزن',
      nameEn: null,
      governorate: {
        id: '3',
        nameAr: 'نابلس',
        nameEn: 'Nablus',
      },
      localAuthority: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      version: '0',
    } as unknown as Village;

    const result = VillageMapper.toResponse(village);

    expect(result.localAuthority).toBeNull();
    expect(result.nameEn).toBeNull();
  });
});
