import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';

import { Role } from '../../common/auth/role.enum';
import { Roles } from '../../common/auth/roles.decorator';
import { ParseSafeIdPipe } from '../../common/utils/safe-integer';
import {
  CreateHistoricalEventDto,
  HistoricalEventVersionQueryDto,
  ListHistoricalEventsQueryDto,
  UpdateHistoricalEventDto,
  UpdateHistoryStatusDto,
} from '../dto/history.dto';
import { HistoricalEventService } from '../services/historical-event.service';

type AuthenticatedRequest = { user: { id: string } };

@Controller('api/v1/villages/:villageId/history/events')
export class HistoricalEventController {
  constructor(private readonly eventService: HistoricalEventService) {}

  // The village timeline, in chronological order.
  @Get()
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findAll(
    @Param('villageId', ParseSafeIdPipe) villageId: number,
    @Query() query: ListHistoricalEventsQueryDto,
  ) {
    return this.eventService.findAll(villageId, query);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.EDITOR, Role.VERIFIER, Role.VIEWER)
  findOne(
    @Param('villageId', ParseSafeIdPipe) villageId: number,
    @Param('id', ParseSafeIdPipe) id: number,
  ) {
    return this.eventService.findOne(villageId, id);
  }

  @Post()
  @Roles(Role.ADMIN, Role.EDITOR)
  create(
    @Param('villageId', ParseSafeIdPipe) villageId: number,
    @Body() dto: CreateHistoricalEventDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventService.create(villageId, dto, request.user.id);
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.EDITOR)
  replace(
    @Param('villageId', ParseSafeIdPipe) villageId: number,
    @Param('id', ParseSafeIdPipe) id: number,
    @Body() dto: UpdateHistoricalEventDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventService.replace(villageId, id, dto, request.user.id);
  }

  // Review decision. Reviewer independence is enforced in the service.
  @Patch(':id/status')
  @Roles(Role.ADMIN, Role.VERIFIER)
  updateStatus(
    @Param('villageId', ParseSafeIdPipe) villageId: number,
    @Param('id', ParseSafeIdPipe) id: number,
    @Body() dto: UpdateHistoryStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventService.changeStatus(villageId, id, dto, request.user.id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async delete(
    @Param('villageId', ParseSafeIdPipe) villageId: number,
    @Param('id', ParseSafeIdPipe) id: number,
    @Query() query: HistoricalEventVersionQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.eventService.delete(villageId, id, query.version, request.user.id);
  }
}
