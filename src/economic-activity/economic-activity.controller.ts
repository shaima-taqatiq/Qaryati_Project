import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { CreateEconomicActivityDto } from './dto/create-economic-activity.dto';
import { EconomicActivityVersionQueryDto, UpdateEconomicActivityDto } from './dto/update-economic-activity.dto';
import { ListEconomicActivitiesQueryDto } from './dto/list-economic-activities-query.dto';
import { Role } from '../common/auth/role.enum';
import { Roles } from '../common/auth/roles.decorator';
import { ParseSafeIdPipe } from '../common/utils/safe-integer';
import { EconomicActivityService } from './economic-activity.service';
import { EconomicActivityResponseDto } from './dto/economic-activity-response.dto';

@Controller('api/v1/villages/:villageId/economic-activities')
export class EconomicActivityController {
  constructor(private readonly activities: EconomicActivityService) {}

  @Put(':activityId')
  @Roles(Role.ADMIN, Role.EDITOR)
  replace(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('activityId', ParseSafeIdPipe) activityId: string | number,
    @Body() dto: UpdateEconomicActivityDto,
    @Req() request: { user: { id: string } },
  ) {
    return this.activities.replace(Number(villageId), Number(activityId), dto, request.user.id);
  }

  @Delete(':activityId')
  @HttpCode(204)
  @Roles(Role.ADMIN)
  remove(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('activityId', ParseSafeIdPipe) activityId: string | number,
    @Query() query: EconomicActivityVersionQueryDto,
    @Req() request: { user: { id: string }; body?: unknown },
  ) {
    if (request.body !== undefined) throw new BadRequestException('DELETE does not accept a request body');
    return this.activities.remove(Number(villageId), Number(activityId), query.version, request.user.id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  create(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Body() dto: CreateEconomicActivityDto,
    @Req() request: { user: { id: string } },
  ): Promise<EconomicActivityResponseDto> {
    return this.activities.create(Number(villageId), dto, request.user.id);
  }

  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Query() query: ListEconomicActivitiesQueryDto,
  ) {
    return this.activities.findAll(Number(villageId), query);
  }

  @Get(':activityId')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(
    // Keep raw path text intact until ParseSafeIdPipe validates it.
    @Param('villageId', ParseSafeIdPipe) villageId: string | number,
    @Param('activityId', ParseSafeIdPipe) activityId: string | number,
  ): Promise<EconomicActivityResponseDto> {
    return this.activities.findOne(Number(villageId), Number(activityId));
  }
}
