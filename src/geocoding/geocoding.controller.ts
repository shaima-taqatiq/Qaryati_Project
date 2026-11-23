import { Controller, Get, Param } from '@nestjs/common';
import { Role } from '../common/auth/role.enum';
import { Roles } from '../common/auth/roles.decorator';
import { ParseSafeIdPipe } from '../common/utils/safe-integer';
import { VillageCandidatesResponseDto } from './geocoding-response.dto';
import { GeocodingService } from './geocoding.service';

@Controller('api/v1/villages/:villageId/location/candidates')
export class GeocodingController {
  constructor(private readonly geocoding: GeocodingService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  async candidates(
    // Preserve the raw path text for ParseSafeIdPipe when global transformation is enabled.
    @Param('villageId', ParseSafeIdPipe) id: string | number,
  ): Promise<VillageCandidatesResponseDto> {
    const villageId = Number(id);
    const { provider, attribution, candidates } = await this.geocoding.lookupVillage(villageId);
    return {
      villageId, provider, attribution: { text: attribution.text, url: attribution.url },
      candidates: candidates.map(({ label, latitude, longitude }) => ({ label, latitude, longitude })),
    };
  }
}
