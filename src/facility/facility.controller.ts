import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { CreateFacilityDto } from './dto/create-facility.dto';
import { FacilityVersionQueryDto, UpdateFacilityDto } from './dto/update-facility.dto';
import { ListFacilitiesQueryDto } from './dto/list-facilities-query.dto';
import { Role } from '../common/auth/role.enum';
import { Roles } from '../common/auth/roles.decorator';
import { ParseSafeIdPipe } from '../common/utils/safe-integer';
import { FacilityService } from './facility.service';
import { FacilityResponseDto } from './dto/facility-response.dto';

@Controller('api/v1/villages/:villageId/facilities')
export class FacilityController {
  constructor(private readonly facilities: FacilityService) {}

  @Put(':facilityId')
  @Roles(Role.ADMIN, Role.EDITOR)
  replace(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('facilityId', ParseSafeIdPipe) facilityId: string | number,
    @Body() dto: UpdateFacilityDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.facilities.replace(Number(villageId), Number(facilityId), dto, request.user.id);
  }

  @Delete(':facilityId')
  @HttpCode(204)
  @Roles(Role.ADMIN)
  remove(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('facilityId', ParseSafeIdPipe) facilityId: string | number,
    @Query() query: FacilityVersionQueryDto,
    @Req() request: { user: { id: string }; body?: unknown },
  ) {
    if (request.body !== undefined) throw new BadRequestException('DELETE does not accept a request body');
    return this.facilities.remove(Number(villageId), Number(facilityId), query.version, request.user.id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  create(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: CreateFacilityDto,
    @Req() request: { user: { id: string } },
  ): Promise<FacilityResponseDto> {
    return this.facilities.create(Number(villageId), dto, request.user.id);
  }

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Query() query: ListFacilitiesQueryDto,
  ) {
    return this.facilities.findAll(Number(villageId), query);
  }

  @Get(':facilityId')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(
    // Keep raw path text intact until ParseSafeIdPipe validates it.
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('facilityId', ParseSafeIdPipe) facilityId: string | number,
  ): Promise<FacilityResponseDto> {
    return this.facilities.findOne(Number(villageId), Number(facilityId));
  }
}
