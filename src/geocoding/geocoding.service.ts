import { Inject, Injectable } from '@nestjs/common';
import { GEOCODING_CONFIG, reliabilityDefaults, type NominatimConfig } from './geocoding.config';
import { ProviderFailure } from './provider-reliability';
import { VillageService } from '../village/services/village.service';
import { GEOCODING_PROVIDER, type GeocodingProvider } from './geocoding-provider';

@Injectable()
export class GeocodingService {
  constructor(
    private readonly villages: VillageService,
    @Inject(GEOCODING_CONFIG) private readonly config: NominatimConfig | null,
    @Inject(GEOCODING_PROVIDER) private readonly provider: GeocodingProvider,
  ) {}

  async lookupVillage(villageId: number) {
    const budget = this.config?.reliability?.deadlineMs ?? reliabilityDefaults.deadlineMs;
    const deadline = performance.now() + budget;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ProviderFailure('deadline')), budget);
    });
    try {
      const village = await Promise.race([this.villages.findOne(villageId), timeout]);
      if (performance.now() >= deadline) throw new ProviderFailure('deadline');
      const result = this.provider.lookup({
        nameAr: village.nameAr, nameEn: village.nameEn, governorate: village.governorate,
      }, deadline);
      return await Promise.race([result, timeout]);
    } finally {
      clearTimeout(timer!);
    }
  }
}
