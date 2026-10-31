import { ParseGeographyIdPipe } from '../safe-integer';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';

import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { ListNearbyPlacesQueryDto } from '../dto/list-nearby-places-query.dto';
import {
  CreateNearbyPlaceDto,
  NearbyPlaceVersionQueryDto,
  UpdateNearbyPlaceDto,
} from '../dto/nearby-place.dto';
import { NearbyPlaceService } from '../services/nearby-place.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('api/v1/villages/:villageId/nearby-places')
export class NearbyPlaceController {
  constructor(private readonly nearbyPlaceService: NearbyPlaceService) {}

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseGeographyIdPipe) villageId: number,
    @Query() query: ListNearbyPlacesQueryDto,
  ) {
    return this.nearbyPlaceService.findAll(villageId, query);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(
    @Param('villageId', ParseGeographyIdPipe) villageId: number,
    @Param('id', ParseGeographyIdPipe) id: number,
  ) {
    return this.nearbyPlaceService.findOne(villageId, id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  create(
    @Param('villageId', ParseGeographyIdPipe) villageId: number,
    @Body() dto: CreateNearbyPlaceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.nearbyPlaceService.create(villageId, dto, request.user.id);
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  replace(
    @Param('villageId', ParseGeographyIdPipe) villageId: number,
    @Param('id', ParseGeographyIdPipe) id: number,
    @Body() dto: UpdateNearbyPlaceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.nearbyPlaceService.replace(villageId, id, dto, request.user.id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseGeographyIdPipe) villageId: number,
    @Param('id', ParseGeographyIdPipe) id: number,
    @Query() query: NearbyPlaceVersionQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.nearbyPlaceService.delete(
      villageId,
      id,
      query.version,
      request.user.id,
    );
  }
}
