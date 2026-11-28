import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { PutVillageLocationDto } from '../dto/put-village-location.dto';
import { VillageLocationService } from '../services/village-location.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('api/v1/villages/:villageId/location')
export class VillageLocationController {
  constructor(private readonly locationService: VillageLocationService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  get(@Param('villageId', ParseSafeIdPipe) villageId: string | number) {
    return this.locationService.get(Number(villageId));
  }

  // 201 when this request created the location, 200 when it replaced it.
  @Put()
  @Roles(Role.ADMIN, Role.EDITOR)
  async put(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: PutVillageLocationDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { created, location } = await this.locationService.put(
      Number(villageId),
      dto,
      request.user.id,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);

    return location;
  }
}
