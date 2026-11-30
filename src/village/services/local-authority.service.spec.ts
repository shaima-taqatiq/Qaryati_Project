import { LocalAuthorityService } from './local-authority.service';

describe('LocalAuthorityService', () => {
  const localAuthorityRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const governorateRepository = {
    findOne: jest.fn(),
  };

  let service: LocalAuthorityService;

  beforeEach(() => {
    jest.clearAllMocks();

    service = new LocalAuthorityService(
      localAuthorityRepository as any,
      governorateRepository as any,
    );
  });

  it('should reject creation when governorate does not exist', async () => {
    governorateRepository.findOne.mockResolvedValue(null);

    await expect(
      service.create({
        governorateId: 999,
        nameAr: 'بلدية اختبار',
        nameEn: 'Test Municipality',
        authorityType: 'MUNICIPALITY',
      }),
    ).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'BUSINESS_RULE_VIOLATION',
        message: 'governorateId does not reference an existing governorate',
        fieldErrors: [
          { field: 'governorateId', message: 'Governorate does not exist' },
        ],
      },
    });

    expect(governorateRepository.findOne).toHaveBeenCalledWith({
      where: { id: 999 },
    });

    expect(localAuthorityRepository.create).not.toHaveBeenCalled();
    expect(localAuthorityRepository.save).not.toHaveBeenCalled();
  });
});